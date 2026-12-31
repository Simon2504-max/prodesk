"""Simultaneous requests: never two automatic charges, never a paid charge voided.

These commit for real, and remove their own rows afterwards.
"""

import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session

from app import appointments, charges, records
from app.models import (
    Account,
    Appointment,
    AppointmentAttendee,
    Charge,
    Client,
    Payment,
    Service,
)
from tests.concurrency import run_together

NOW = datetime.now(UTC)
STAMPS = {"created_at": NOW, "updated_at": NOW}


@dataclass
class Ids:
    account: uuid.UUID
    client: uuid.UUID
    session: uuid.UUID
    cheaper: uuid.UUID


@pytest.fixture
def ids(engine: Engine) -> Iterator[Ids]:
    """A committed session of 10000 agorot, with a client who is not booked yet."""
    ids = Ids(*(uuid.uuid4() for _ in range(4)))
    own = {"account_id": ids.account, **STAMPS}
    lesson = uuid.uuid4()
    try:
        with Session(engine) as db:
            db.add(Account(id=ids.account, name="Demo Studio"))
            db.flush()
            db.add(Client(id=ids.client, name="Demo", **own))
            for service_id, price in ((lesson, 10_000), (ids.cheaper, 3_000)):
                db.add(Service(id=service_id, name="Demo", default_price_agorot=price, **own))
            db.flush()
            period = {"starts_at": NOW, "ends_at": NOW + timedelta(hours=1)}
            db.add(Appointment(id=ids.session, service_id=lesson, **period, **own))
            db.commit()
        yield ids
    finally:
        with Session(engine) as db:
            for model in (Payment, Charge, AppointmentAttendee, Appointment, Client, Service):
                db.execute(delete(model).where(model.account_id == ids.account))
            db.execute(delete(Account).where(Account.id == ids.account))
            db.commit()


def all_charges(engine: Engine, ids: Ids) -> list[Charge]:
    with Session(engine) as db:
        return list(db.scalars(select(Charge).where(Charge.account_id == ids.account)))


def test_simultaneous_adds_create_one_charge(engine: Engine, ids: Ids) -> None:
    added = []

    def add(db: Session) -> None:
        _, new = appointments.add_attendee(db, ids.account, ids.session, ids.client)
        added.append(new)

    def hold(db: Session) -> None:
        records.get(db, Appointment, ids.account, ids.session, lock=True)

    accepted = run_together(engine, hold, [add] * 5)

    assert accepted == [True] * 5
    assert sorted(added) == [False] * 4 + [True]
    (charge,) = all_charges(engine, ids)
    assert (charge.source, charge.status) == ("auto", "active")


RIVALS: dict[str, Callable[[Session, Ids], object]] = {
    "absent": lambda db, ids: appointments.set_attendance(
        db, ids.account, ids.session, ids.client, "absent"
    ),
    "remove": lambda db, ids: appointments.remove_attendee(
        db, ids.account, ids.session, ids.client
    ),
    "cancel": lambda db, ids: appointments.set_cancelled(
        db, ids.account, ids.session, cancelled=True
    ),
    "delete": lambda db, ids: appointments.delete(db, ids.account, ids.session),
    "cheaper service": lambda db, ids: appointments.update(
        db, ids.account, ids.session, {"service_id": ids.cheaper}
    ),
}


@pytest.mark.parametrize("payment_first", [True, False])
@pytest.mark.parametrize("rival", RIVALS)
def test_a_payment_and_a_booking_change_never_contradict_each_other(
    engine: Engine, ids: Ids, rival: str, payment_first: bool
) -> None:
    with Session(engine) as db:
        appointments.add_attendee(db, ids.account, ids.session, ids.client)
    (charge,) = all_charges(engine, ids)
    payment = {"amount_agorot": 10_000, "paid_on": date(2026, 1, 10)}
    payment |= {"method": None, "note": None}

    def hold(db: Session) -> None:
        records.get(db, Charge, ids.account, charge.id, lock=True)

    def pay(db: Session) -> None:
        charges.add_payment(db, ids.account, charge.id, payment)

    def change(db: Session) -> None:
        RIVALS[rival](db, ids)

    operations = [pay, change] if payment_first else [change, pay]
    accepted = dict(zip(operations, run_together(engine, hold, operations)))

    # The booking always changes. The payment is refused when it comes too late.
    assert accepted == {change: True, pay: payment_first}
    with Session(engine) as db:
        found = charges.get(db, ids.account, charge.id)
    if payment_first:
        assert (found.status, found.amount_agorot, found.paid_agorot) == (
            "active",
            10_000,
            10_000,
        )
    elif rival == "cheaper service":
        assert (found.status, found.amount_agorot) == ("active", 3_000)
    else:
        assert (found.status, found.paid_agorot) == ("void", 0)


def test_simultaneous_deletions_delete_once(engine: Engine, ids: Ids) -> None:
    results = []

    def remove(db: Session) -> None:
        try:
            appointments.delete(db, ids.account, ids.session)
            results.append("deleted")
        except records.RecordNotFound:
            results.append("not found")

    def hold(db: Session) -> None:
        records.get(db, Appointment, ids.account, ids.session, lock=True)

    run_together(engine, hold, [remove] * 3)

    assert sorted(results) == ["deleted", "not found", "not found"]


@pytest.mark.parametrize("by_hand_first", [True, False])
def test_voiding_by_hand_and_marking_absent_together(
    engine: Engine, ids: Ids, by_hand_first: bool
) -> None:
    with Session(engine) as db:
        appointments.add_attendee(db, ids.account, ids.session, ids.client)
    (charge,) = all_charges(engine, ids)

    def hold(db: Session) -> None:
        records.get(db, Charge, ids.account, charge.id, lock=True)

    operations = [
        lambda db: charges.void(db, ids.account, charge.id),
        lambda db: RIVALS["absent"](db, ids),
    ]
    accepted = run_together(engine, hold, operations if by_hand_first else operations[::-1])

    assert accepted == [True, True]
    assert [found.status for found in all_charges(engine, ids)] == ["void"]
