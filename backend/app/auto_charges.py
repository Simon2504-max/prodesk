"""Automatic charges: what each attendee of an appointment owes for it.

`decide` is the only place with the rules. Every operation on a booking goes through it:
it takes a `snapshot`, makes its change, then calls `sync` in the same transaction.
"""

import uuid
from dataclasses import dataclass
from datetime import date
from enum import Enum
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import charges, records
from app.models import Appointment, AppointmentAttendee, Charge, Client, Service


@dataclass(frozen=True)
class Terms:
    """What an appointment asks from each client who owes it."""

    scheduled: bool
    due_date: date
    service_id: uuid.UUID | None = None
    description: str | None = None
    amount_agorot: int = 0

    def charge_values(self) -> dict[str, Any]:
        return {
            "service_id": self.service_id,
            "description": self.description,
            "amount_agorot": self.amount_agorot,
            "due_date": self.due_date,
        }


@dataclass(frozen=True)
class Booking:
    """One client in one appointment. The attendance is None for who does not attend."""

    terms: Terms
    attendance: str | None

    @property
    def owes(self) -> bool:
        return (
            self.terms.scheduled
            and self.terms.amount_agorot > 0
            and self.attendance not in (None, "absent")
        )


class Action(Enum):
    LEAVE = "Left"
    CREATE = "Created"
    UPDATE = "Updated"
    VOID = "Voided"


def decide(
    before: Booking,
    after: Booking,
    *,
    has_charge: bool,
    has_payment: bool = False,
    archived: bool = False,
) -> tuple[Action, dict[str, Any]]:
    """What to do with the active automatic charge, and the values to write in it.

    `before` and `after` surround the operation. Comparing them, rather than looking only
    at the result, keeps what was done by hand: a voided charge or an edited amount.
    """
    if not has_charge:
        if after.owes and not before.owes and not archived:
            return Action.CREATE, after.terms.charge_values()
        return Action.LEAVE, {}
    if has_payment:
        return Action.LEAVE, {}
    if not after.owes:
        return Action.VOID, {}
    changes = after.terms.charge_values()
    if after.terms.service_id == before.terms.service_id:
        # The price may have changed since, or the amount may have been edited by hand.
        changes = {"due_date": after.terms.due_date}
    if after.terms.due_date == before.terms.due_date:
        del changes["due_date"]
    return (Action.UPDATE, changes) if changes else (Action.LEAVE, {})


@dataclass(frozen=True)
class Snapshot:
    """An appointment and its attendance at one moment."""

    terms: Terms
    attendance: dict[uuid.UUID, str]

    def booking(self, client_id: uuid.UUID) -> Booking:
        return Booking(self.terms, self.attendance.get(client_id))


def _terms(db: Session, appointment: Appointment) -> Terms:
    terms = {
        "scheduled": appointment.status == "scheduled",
        "due_date": charges.local_date(appointment.starts_at),
    }
    if appointment.service_id is None:
        return Terms(**terms)
    # Archived services are fine: the price is still known.
    service = records.get(db, Service, appointment.account_id, appointment.service_id)
    return Terms(
        **terms,
        service_id=service.id,
        description=service.name,
        amount_agorot=service.default_price_agorot,
    )


def snapshot(
    db: Session, appointment: Appointment, client_id: uuid.UUID | None = None
) -> Snapshot:
    """For one client, or for every attendee. The appointment must be locked."""
    query = select(AppointmentAttendee.client_id, AppointmentAttendee.attendance).where(
        AppointmentAttendee.appointment_id == appointment.id,
        AppointmentAttendee.account_id == appointment.account_id,
    )
    if client_id is not None:
        query = query.where(AppointmentAttendee.client_id == client_id)
    rows = db.execute(query.order_by(AppointmentAttendee.client_id).with_for_update())
    return Snapshot(_terms(db, appointment), {row.client_id: row.attendance for row in rows})


def _lock_active(
    db: Session, appointment: Appointment, client_id: uuid.UUID | None
) -> dict[uuid.UUID, Charge]:
    """By client. Always locked in the same order, so two operations cannot deadlock."""
    query = select(Charge).where(
        Charge.account_id == appointment.account_id,
        Charge.appointment_id == appointment.id,
        Charge.source == "auto",
        Charge.status == "active",
    )
    if client_id is not None:
        query = query.where(Charge.client_id == client_id)
    query = query.order_by(Charge.id).with_for_update()
    found = db.scalars(query.execution_options(populate_existing=True))
    return {charge.client_id: charge for charge in found}


def active_ids(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID
) -> dict[uuid.UUID, uuid.UUID]:
    """The active automatic charge of each client, in one query for the whole list."""
    query = select(Charge.client_id, Charge.id).where(
        Charge.account_id == account_id,
        Charge.appointment_id == appointment_id,
        Charge.source == "auto",
        Charge.status == "active",
    )
    return {row.client_id: row.id for row in db.execute(query)}


def _archived(
    db: Session, account_id: uuid.UUID, client_ids: set[uuid.UUID]
) -> set[uuid.UUID]:
    query = select(Client.id).where(
        Client.account_id == account_id,
        Client.id.in_(client_ids),
        Client.archived_at.is_not(None),
    )
    return set(db.scalars(query))


def sync(
    db: Session,
    appointment: Appointment,
    before: Snapshot,
    client_id: uuid.UUID | None = None,
) -> list[tuple[Action, uuid.UUID]]:
    """Bring the automatic charges in line with a change, and return what was done.

    The caller commits, so that the change and its charges are saved together or not at
    all. Without a client, this covers every attendee, and whoever left a charge behind.
    """
    account_id = appointment.account_id
    after = snapshot(db, appointment, client_id)
    active = _lock_active(db, appointment, client_id)
    # A separate query, after the lock: it sees the payments committed in the meantime.
    paid = charges.paid_charge_ids(db, account_id, [charge.id for charge in active.values()])
    concerned = before.attendance.keys() | after.attendance.keys() | active.keys()
    archived = _archived(db, account_id, concerned)
    now = charges.utc_now()
    done = []
    for client in sorted(concerned):
        charge = active.get(client)
        action, values = decide(
            before.booking(client),
            after.booking(client),
            has_charge=charge is not None,
            has_payment=charge is not None and charge.id in paid,
            archived=client in archived,
        )
        if action is Action.LEAVE:
            continue
        if action is Action.CREATE:
            charge = Charge(
                id=uuid.uuid4(),
                account_id=account_id,
                client_id=client,
                appointment_id=appointment.id,
                source="auto",
                created_at=now,
                updated_at=now,
                **values,
            )
            db.add(charge)
        elif action is Action.UPDATE:
            for field, value in values.items():
                setattr(charge, field, value)
            charge.updated_at = now
        else:
            charges.mark_void(charge)
        done.append((action, charge.id))
    return done
