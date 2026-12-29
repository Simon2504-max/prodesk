import uuid
from datetime import UTC, datetime, timedelta

import pytest
from alembic import command
from sqlalchemy import Connection, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Account,
    Appointment,
    AppointmentAttendee,
    Client,
    Service,
    User,
)
from tests.conftest import alembic_config


NOW = datetime.now(UTC)
STAMPS = {"created_at": NOW, "updated_at": NOW}
HOUR = timedelta(hours=1)


def add_account(db: Session) -> uuid.UUID:
    account = Account(id=uuid.uuid4(), name="Demo Studio")
    db.add(account)
    db.flush()
    return account.id


def add_record(db: Session, model: type, account_id: uuid.UUID) -> uuid.UUID:
    values = {"default_price_agorot": 0} if model is Service else {}
    record = model(account_id=account_id, name="Demo", **values, **STAMPS)
    db.add(record)
    db.flush()
    return record.id


def add_appointment(db: Session, account_id: uuid.UUID, **values: object) -> uuid.UUID:
    period = {"starts_at": NOW, "ends_at": NOW + HOUR}
    appointment = Appointment(account_id=account_id, **STAMPS, **(period | values))
    db.add(appointment)
    db.flush()
    return appointment.id


def test_models_and_migrations_match(connection: Connection) -> None:
    # Raises if autogenerate would produce a new migration.
    command.check(alembic_config(connection))


def test_migrations_can_be_reverted_and_applied_again(connection: Connection) -> None:
    # PostgreSQL rolls back schema changes too, so other tests are not affected.
    command.downgrade(alembic_config(connection), "base")
    assert set(inspect(connection).get_table_names()) == {"alembic_version"}

    command.upgrade(alembic_config(connection), "head")
    assert {
        "accounts",
        "users",
        "clients",
        "services",
        "appointments",
        "appointment_attendees",
    } <= set(inspect(connection).get_table_names())


def test_appointments_migration_keeps_existing_records(
    connection: Connection, db: Session
) -> None:
    account_id = add_account(db)
    add_record(db, Client, account_id)
    add_record(db, Service, account_id)
    db.commit()

    def existing() -> list[tuple]:
        return [
            tuple(row)
            for table in ("clients", "services")
            for row in connection.execute(text(f"SELECT * FROM {table}"))
        ]

    before = existing()
    assert len(before) == 2

    command.downgrade(alembic_config(connection), "0002")
    assert "appointments" not in inspect(connection).get_table_names()
    assert inspect(connection).get_unique_constraints("clients") == []
    assert existing() == before

    command.upgrade(alembic_config(connection), "0003")
    assert existing() == before


def test_database_refuses_an_email_that_is_not_lowercase(db: Session) -> None:
    account = Account(id=uuid.uuid4(), name="Demo Studio")
    db.add(account)
    db.add(User(account=account, email="Demo@example.com", password_hash="fake"))

    with pytest.raises(IntegrityError, match="ck_users_email_lowercase"):
        db.flush()


@pytest.mark.parametrize(
    ("model", "values", "constraint"),
    [
        (Client, {"email": "Dana@example.com"}, "ck_clients_email_lowercase"),
        (Service, {"default_price_agorot": -1}, "ck_services_default_price_range"),
        (Service, {"default_price_agorot": 10_000_001}, "ck_services_default_price_range"),
    ],
)
def test_database_refuses_invalid_records(
    db: Session, model: type, values: dict, constraint: str
) -> None:
    account = Account(id=uuid.uuid4(), name="Demo Studio")
    db.add(account)
    db.flush()
    now = datetime.now(UTC)
    db.add(
        model(account_id=account.id, name="Demo", created_at=now, updated_at=now, **values)
    )

    with pytest.raises(IntegrityError, match=constraint):
        db.flush()


@pytest.mark.parametrize(
    ("values", "constraint"),
    [
        ({"status": "done"}, "ck_appointments_status_valid"),
        ({"status": "cancelled"}, "ck_appointments_cancelled_at_matches_status"),
        ({"cancelled_at": NOW}, "ck_appointments_cancelled_at_matches_status"),
        ({"ends_at": NOW}, "ck_appointments_ends_after_start"),
        (
            {"ends_at": NOW + 24 * HOUR + timedelta(microseconds=1)},
            "ck_appointments_duration_max",
        ),
    ],
)
def test_database_refuses_invalid_appointments(
    db: Session, values: dict, constraint: str
) -> None:
    account_id = add_account(db)

    with pytest.raises(IntegrityError, match=constraint):
        add_appointment(db, account_id, **values)


def test_database_refuses_an_invalid_attendance(db: Session) -> None:
    account_id = add_account(db)
    db.add(
        AppointmentAttendee(
            appointment_id=add_appointment(db, account_id),
            client_id=add_record(db, Client, account_id),
            account_id=account_id,
            attendance="late",
            **STAMPS,
        )
    )

    with pytest.raises(IntegrityError, match="ck_appointment_attendees_attendance_valid"):
        db.flush()


def test_database_refuses_a_service_of_another_account(db: Session) -> None:
    a, b = add_account(db), add_account(db)
    service_id = add_record(db, Service, b)
    add_appointment(db, b, service_id=service_id)

    with pytest.raises(IntegrityError, match="fk_appointments_service_id_services"):
        add_appointment(db, a, service_id=service_id)


@pytest.mark.parametrize(
    ("appointment_of", "client_of", "constraint"),
    [
        ("a", "b", "fk_appointment_attendees_client_id_clients"),
        ("b", "a", "fk_appointment_attendees_appointment_id_appointments"),
    ],
)
def test_database_refuses_an_attendee_across_accounts(
    db: Session, appointment_of: str, client_of: str, constraint: str
) -> None:
    accounts = {"a": add_account(db), "b": add_account(db)}
    db.add(
        AppointmentAttendee(
            appointment_id=add_appointment(db, accounts[appointment_of]),
            client_id=add_record(db, Client, accounts[client_of]),
            account_id=accounts["a"],
            **STAMPS,
        )
    )

    with pytest.raises(IntegrityError, match=constraint):
        db.flush()
