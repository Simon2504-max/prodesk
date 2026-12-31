"""Appointment rules, independent of HTTP. Every operation is scoped to an account.

Every change locks the appointment first, so that concurrent requests on the same
appointment are applied one after the other. Automatic charges follow each change, in the
same transaction: see app.auto_charges.
"""

import logging
import uuid
from collections import defaultdict
from collections.abc import Collection, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session, joinedload

from app import auto_charges, records
from app.models import Appointment, AppointmentAttendee, Client, Service
from app.records import InvalidValue, RuleConflict

logger = logging.getLogger(__name__)

MAX_DURATION = timedelta(hours=24)
MAX_LIST_PERIOD = timedelta(days=92)
MAX_ATTENDEES = 200


def _check_period(
    start: datetime, end: datetime, *, longest: timedelta, end_field: str
) -> None:
    if end <= start:
        raise InvalidValue(end_field, "period_not_positive")
    if end - start > longest:
        raise InvalidValue(end_field, "period_too_long")


def _check_service(db: Session, account_id: uuid.UUID, service_id: uuid.UUID) -> None:
    service = records.get(db, Service, account_id, service_id)
    if service.archived_at is not None:
        raise RuleConflict(f"Service {service_id} is archived")


def _get_for_change(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID
) -> Appointment:
    appointment = records.get(db, Appointment, account_id, appointment_id, lock=True)
    if appointment.status == "cancelled":
        raise RuleConflict(f"Appointment {appointment_id} is cancelled")
    return appointment


def _commit_with_charges(
    db: Session,
    appointment: Appointment,
    before: auto_charges.Snapshot,
    client_id: uuid.UUID | None = None,
) -> None:
    """Save the change together with what it does to the automatic charges."""
    done = auto_charges.sync(db, appointment, before, client_id)
    db.commit()
    for action, charge_id in done:
        logger.info("%s automatic Charge %s", action.value, charge_id)


def create(db: Session, account_id: uuid.UUID, values: dict[str, Any]) -> Appointment:
    _check_period(
        values["starts_at"], values["ends_at"], longest=MAX_DURATION, end_field="ends_at"
    )
    _check_service(db, account_id, values["service_id"])
    return records.create(db, Appointment, account_id, values)


def list_overlapping(
    db: Session,
    account_id: uuid.UUID,
    *,
    start: datetime,
    end: datetime,
    include_cancelled: bool,
    limit: int,
    offset: int,
) -> Sequence[Appointment]:
    """An appointment that only touches the period, at either end, is not included."""
    _check_period(start, end, longest=MAX_LIST_PERIOD, end_field="to")
    query = (
        select(Appointment)
        .options(joinedload(Appointment.service))
        .where(
            Appointment.account_id == account_id,
            Appointment.deleted_at.is_(None),
            Appointment.starts_at < end,
            Appointment.ends_at > start,
        )
    )
    if not include_cancelled:
        query = query.where(Appointment.status != "cancelled")
    query = query.order_by(Appointment.starts_at, Appointment.id)
    return db.scalars(query.limit(limit).offset(offset)).all()


def update(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, changes: dict[str, Any]
) -> Appointment:
    """Apply validated changes. Without any change, the record is left untouched."""
    appointment = _get_for_change(db, account_id, appointment_id)
    if not changes:
        return appointment
    # Saved before the service was required: the first change must choose one.
    if appointment.service_id is None and "service_id" not in changes:
        raise InvalidValue("service_id", "missing")
    _check_period(
        changes.get("starts_at", appointment.starts_at),
        changes.get("ends_at", appointment.ends_at),
        longest=MAX_DURATION,
        end_field="ends_at",
    )
    service_id = changes.get("service_id")
    # A service archived later stays on the appointments that already use it.
    if service_id is not None and service_id != appointment.service_id:
        _check_service(db, account_id, service_id)
    before = None
    if {"service_id", "starts_at"} & changes.keys():
        before = auto_charges.snapshot(db, appointment)
    for field, value in changes.items():
        setattr(appointment, field, value)
    appointment.updated_at = datetime.now(UTC)
    if before is None:
        db.commit()
    else:
        _commit_with_charges(db, appointment, before)
    logger.info("Updated Appointment %s", appointment.id)
    return appointment


def set_cancelled(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, *, cancelled: bool
) -> Appointment:
    """Cancel or uncancel. Repeating the call keeps the first cancellation date."""
    appointment = records.get(db, Appointment, account_id, appointment_id, lock=True)
    if cancelled != (appointment.status == "cancelled"):
        before = auto_charges.snapshot(db, appointment)
        now = datetime.now(UTC)
        appointment.status = "cancelled" if cancelled else "scheduled"
        appointment.cancelled_at = now if cancelled else None
        appointment.updated_at = now
        _commit_with_charges(db, appointment, before)
        logger.info(
            "%s Appointment %s", "Cancelled" if cancelled else "Uncancelled", appointment.id
        )
    return appointment


def delete(db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID) -> None:
    """Mark as deleted, for good. The attendees and the charges stay in the database.

    The charges follow as when cancelling, also for an appointment already cancelled.
    """
    appointment = records.get(db, Appointment, account_id, appointment_id, lock=True)
    before = auto_charges.snapshot(db, appointment)
    now = datetime.now(UTC)
    if appointment.status != "cancelled":
        appointment.status = "cancelled"
        appointment.cancelled_at = now
    appointment.deleted_at = now
    appointment.updated_at = now
    _commit_with_charges(db, appointment, before)
    logger.info("Deleted Appointment %s", appointment_id)


def list_attendees(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID
) -> Sequence[AppointmentAttendee]:
    query = (
        select(AppointmentAttendee)
        .join(Client, Client.id == AppointmentAttendee.client_id)
        .where(
            AppointmentAttendee.appointment_id == appointment_id,
            AppointmentAttendee.account_id == account_id,
        )
        .order_by(func.lower(Client.name), Client.id)
    )
    return db.scalars(query).all()


def attendees_by_appointment(
    db: Session, account_id: uuid.UUID, appointment_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, list[Row]]:
    """Who is in each appointment, by name, in one query for all of them."""
    query = (
        select(
            AppointmentAttendee.appointment_id,
            AppointmentAttendee.client_id,
            AppointmentAttendee.attendance,
            Client.name.label("client_name"),
        )
        .join(Client, Client.id == AppointmentAttendee.client_id)
        .where(
            AppointmentAttendee.account_id == account_id,
            Client.account_id == account_id,
            AppointmentAttendee.appointment_id.in_(appointment_ids),
        )
        .order_by(func.lower(Client.name), Client.id)
    )
    found = defaultdict(list)
    for row in db.execute(query):
        found[row.appointment_id].append(row)
    return found


def _find_attendee(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, client_id: uuid.UUID
) -> AppointmentAttendee | None:
    return db.scalar(
        select(AppointmentAttendee).where(
            AppointmentAttendee.appointment_id == appointment_id,
            AppointmentAttendee.client_id == client_id,
            AppointmentAttendee.account_id == account_id,
        )
    )


def _get_attendee(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, client_id: uuid.UUID
) -> AppointmentAttendee:
    attendee = _find_attendee(db, account_id, appointment_id, client_id)
    if attendee is None:
        raise records.RecordNotFound
    return attendee


def add_attendee(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, client_id: uuid.UUID
) -> tuple[AppointmentAttendee, bool]:
    """Return the attendee, and whether it was added by this call."""
    appointment = _get_for_change(db, account_id, appointment_id)
    client = records.get(db, Client, account_id, client_id)
    attendee = _find_attendee(db, account_id, appointment_id, client_id)
    if attendee is not None:
        return attendee, False
    if client.archived_at is not None:
        raise RuleConflict(f"Client {client_id} is archived")
    count = db.scalar(
        select(func.count())
        .select_from(AppointmentAttendee)
        .where(
            AppointmentAttendee.appointment_id == appointment_id,
            AppointmentAttendee.account_id == account_id,
        )
    )
    if count >= MAX_ATTENDEES:
        raise RuleConflict(f"Appointment {appointment_id} is full")
    before = auto_charges.snapshot(db, appointment, client_id)
    now = datetime.now(UTC)
    attendee = AppointmentAttendee(
        appointment_id=appointment_id,
        client_id=client_id,
        account_id=account_id,
        created_at=now,
        updated_at=now,
    )
    db.add(attendee)
    _commit_with_charges(db, appointment, before, client_id)
    logger.info("Added Client %s to Appointment %s", client_id, appointment_id)
    return attendee, True


def set_attendance(
    db: Session,
    account_id: uuid.UUID,
    appointment_id: uuid.UUID,
    client_id: uuid.UUID,
    attendance: str,
) -> AppointmentAttendee:
    appointment = _get_for_change(db, account_id, appointment_id)
    attendee = _get_attendee(db, account_id, appointment_id, client_id)
    before = auto_charges.snapshot(db, appointment, client_id)
    attendee.attendance = attendance
    attendee.updated_at = datetime.now(UTC)
    _commit_with_charges(db, appointment, before, client_id)
    logger.info(
        "Set attendance of Client %s in Appointment %s", client_id, appointment_id
    )
    return attendee


def remove_attendee(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, client_id: uuid.UUID
) -> None:
    """Recorded attendance must first be reset, so that it is never lost by accident."""
    appointment = _get_for_change(db, account_id, appointment_id)
    attendee = _get_attendee(db, account_id, appointment_id, client_id)
    if attendee.attendance != "expected":
        raise RuleConflict(
            f"Attendance of Client {client_id} in Appointment {appointment_id} is recorded"
        )
    before = auto_charges.snapshot(db, appointment, client_id)
    db.delete(attendee)
    _commit_with_charges(db, appointment, before, client_id)
    logger.info("Removed Client %s from Appointment %s", client_id, appointment_id)
