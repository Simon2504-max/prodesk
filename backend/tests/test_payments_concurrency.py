"""Simultaneous requests can never make the payments exceed the charge.

Unlike the other tests, these commit for real, since one transaction cannot see the
uncommitted rows of another. They remove their own rows afterwards.
"""

import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import Engine, delete
from sqlalchemy.orm import Session

from app import charges, records
from app.models import Account, Charge, Client, Payment
from tests.concurrency import run_together

NOW = datetime.now(UTC)
STAMPS = {"created_at": NOW, "updated_at": NOW}


@pytest.fixture
def charge(engine: Engine) -> Iterator[tuple[uuid.UUID, uuid.UUID]]:
    """The account id and the id of a committed charge of 10000 agorot."""
    account_id, client_id, charge_id = (uuid.uuid4() for _ in range(3))
    try:
        with Session(engine) as db:
            db.add(Account(id=account_id, name="Demo Studio"))
            db.flush()
            db.add(Client(id=client_id, account_id=account_id, name="Demo", **STAMPS))
            db.flush()
            db.add(
                Charge(
                    id=charge_id,
                    account_id=account_id,
                    client_id=client_id,
                    description="Demo",
                    amount_agorot=10_000,
                    **STAMPS,
                )
            )
            db.commit()
        yield account_id, charge_id
    finally:
        with Session(engine) as db:
            for model in (Payment, Charge, Client):
                db.execute(delete(model).where(model.account_id == account_id))
            db.execute(delete(Account).where(Account.id == account_id))
            db.commit()


def hold(charge: tuple[uuid.UUID, uuid.UUID]) -> Callable[[Session], object]:
    return lambda db: records.get(db, Charge, *charge, lock=True)


def pay(charge: tuple[uuid.UUID, uuid.UUID], amount: int) -> Callable[[Session], object]:
    values = {
        "amount_agorot": amount,
        "paid_on": date(2026, 1, 10),
        "method": None,
        "note": None,
    }
    return lambda db: charges.add_payment(db, *charge, values)


def test_simultaneous_payments_cannot_exceed_the_charge(
    engine: Engine, charge: tuple[uuid.UUID, uuid.UUID]
) -> None:
    accepted = run_together(engine, hold(charge), [pay(charge, 3_000)] * 8)

    assert sum(accepted) == 3
    with Session(engine) as db:
        found = charges.get(db, *charge)
        assert (found.paid_agorot, found.remaining_agorot) == (9_000, 1_000)
        assert len(charges.list_payments(db, *charge)) == 3


@pytest.mark.parametrize("rival", ["lower the amount", "void"])
def test_payment_and_charge_change_cannot_both_win(
    engine: Engine, charge: tuple[uuid.UUID, uuid.UUID], rival: str
) -> None:
    changes = {
        "lower the amount": lambda db: charges.update(
            db, *charge, {"amount_agorot": 5_000}
        ),
        "void": lambda db: charges.void(db, *charge),
    }

    paid, changed = run_together(
        engine, hold(charge), [pay(charge, 10_000), changes[rival]]
    )

    assert paid != changed
    with Session(engine) as db:
        found = charges.get(db, *charge)
        assert found.paid_agorot == (10_000 if paid else 0)
        assert found.paid_agorot <= found.amount_agorot
        assert (found.status == "void") == (changed and rival == "void")
