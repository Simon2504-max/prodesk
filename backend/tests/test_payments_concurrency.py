"""Simultaneous requests can never make the payments exceed the charge.

Unlike the other tests, these commit for real, since one transaction cannot see the
uncommitted rows of another. They remove their own rows afterwards.
"""

import time
import uuid
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import Engine, delete, text
from sqlalchemy.orm import Session

from app import charges, records
from app.models import Account, Charge, Client, Payment
from app.records import RuleConflict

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


def run_together(
    engine: Engine,
    charge: tuple[uuid.UUID, uuid.UUID],
    operations: list[Callable[[Session], object]],
) -> list[bool]:
    """Run each operation in its own transaction. Return which ones were accepted.

    The charge stays locked until all of them are waiting, so that they really overlap.
    """

    def attempt(operation: Callable[[Session], object]) -> bool:
        with Session(engine) as db:
            try:
                operation(db)
            except RuleConflict:
                return False
            return True

    def waiting() -> int:
        with engine.connect() as connection:
            return connection.scalar(
                text(
                    "SELECT count(*) FROM pg_stat_activity"
                    " WHERE datname = current_database() AND wait_event_type = 'Lock'"
                )
            )

    with ThreadPoolExecutor(len(operations)) as pool:
        with Session(engine) as holder:
            records.get(holder, Charge, *charge, lock=True)
            attempts = [pool.submit(attempt, operation) for operation in operations]
            deadline = time.monotonic() + 10
            while (count := waiting()) < len(operations) and time.monotonic() < deadline:
                time.sleep(0.02)
        # The lock is released here, before any assertion.
        accepted = [future.result(timeout=10) for future in attempts]
    assert count == len(operations)
    return accepted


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
    accepted = run_together(engine, charge, [pay(charge, 3_000)] * 8)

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

    paid, changed = run_together(engine, charge, [pay(charge, 10_000), changes[rival]])

    assert paid != changed
    with Session(engine) as db:
        found = charges.get(db, *charge)
        assert found.paid_agorot == (10_000 if paid else 0)
        assert found.paid_agorot <= found.amount_agorot
        assert (found.status == "void") == (changed and rival == "void")
