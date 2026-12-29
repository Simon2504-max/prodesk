import uuid

import pytest
from alembic import command
from sqlalchemy import Connection, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Account, User
from tests.conftest import alembic_config


def test_models_and_migrations_match(connection: Connection) -> None:
    # Raises if autogenerate would produce a new migration.
    command.check(alembic_config(connection))


def test_migrations_can_be_reverted_and_applied_again(connection: Connection) -> None:
    # PostgreSQL rolls back schema changes too, so other tests are not affected.
    command.downgrade(alembic_config(connection), "base")
    assert set(inspect(connection).get_table_names()) == {"alembic_version"}

    command.upgrade(alembic_config(connection), "head")
    assert {"accounts", "users"} <= set(inspect(connection).get_table_names())


def test_database_refuses_an_email_that_is_not_lowercase(db: Session) -> None:
    account = Account(id=uuid.uuid4(), name="Demo Studio")
    db.add(account)
    db.add(User(account=account, email="Demo@example.com", password_hash="fake"))

    with pytest.raises(IntegrityError, match="ck_users_email_lowercase"):
        db.flush()
