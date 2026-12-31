"""Run operations that really overlap, each in its own committed transaction."""

import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from app.records import RuleConflict

type Operation = Callable[[Session], object]


def run_together(engine: Engine, lock: Operation, operations: list[Operation]) -> list[bool]:
    """Return which operations were accepted.

    `lock` holds a row they all need until all of them are waiting for it. They start to
    wait in the order of the list, and PostgreSQL serves the first one first.
    """

    def attempt(operation: Operation) -> bool:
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

    attempts = []
    with ThreadPoolExecutor(len(operations)) as pool:
        with Session(engine) as holder:
            lock(holder)
            deadline = time.monotonic() + 10
            for operation in operations:
                attempts.append(pool.submit(attempt, operation))
                while (
                    count := waiting()
                ) < len(attempts) and time.monotonic() < deadline:
                    time.sleep(0.01)
        # The lock is released here, before any assertion.
        accepted = [future.result(timeout=10) for future in attempts]
    assert count == len(operations)
    return accepted
