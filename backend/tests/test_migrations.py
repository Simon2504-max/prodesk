import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from alembic import command
from sqlalchemy import Connection, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Account,
    Appointment,
    AppointmentAttendee,
    Charge,
    Client,
    Payment,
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


def add_charge(db: Session, account_id: uuid.UUID, **values: object) -> uuid.UUID:
    if "client_id" not in values:
        values["client_id"] = add_record(db, Client, account_id)
    defaults = {"description": "Demo", "amount_agorot": 15_000}
    charge = Charge(account_id=account_id, **STAMPS, **(defaults | values))
    db.add(charge)
    db.flush()
    return charge.id


def add_payment(
    db: Session, account_id: uuid.UUID, charge_id: uuid.UUID, **values: object
) -> uuid.UUID:
    defaults = {"amount_agorot": 7_500, "paid_on": date(2026, 1, 10)}
    payment = Payment(
        account_id=account_id, charge_id=charge_id, **STAMPS, **(defaults | values)
    )
    db.add(payment)
    db.flush()
    return payment.id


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
        "charges",
        "payments",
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


def test_charges_migration_keeps_existing_records(
    connection: Connection, db: Session
) -> None:
    account_id = add_account(db)
    client_id = add_record(db, Client, account_id)
    service_id = add_record(db, Service, account_id)
    appointment_id = add_appointment(db, account_id, service_id=service_id)
    db.add(
        AppointmentAttendee(
            appointment_id=appointment_id,
            client_id=client_id,
            account_id=account_id,
            **STAMPS,
        )
    )
    charge_id = add_charge(
        db,
        account_id,
        client_id=client_id,
        service_id=service_id,
        appointment_id=appointment_id,
    )
    add_payment(db, account_id, charge_id)
    db.commit()

    # Without the column that a later migration adds.
    columns = {"appointments": "id, account_id, service_id, starts_at, ends_at, status"}

    def existing() -> list[tuple]:
        return [
            tuple(row)
            for table in ("clients", "services", "appointments", "appointment_attendees")
            for row in connection.execute(
                text(f"SELECT {columns.get(table, '*')} FROM {table}")
            )
        ]

    before = existing()
    assert len(before) == 4

    command.downgrade(alembic_config(connection), "0003")
    assert {"charges", "payments"}.isdisjoint(inspect(connection).get_table_names())
    assert existing() == before

    command.upgrade(alembic_config(connection), "0004")
    assert existing() == before
    assert connection.scalar(text("SELECT count(*) FROM charges")) == 0


def test_automatic_charges_migration_keeps_existing_records(
    connection: Connection, db: Session
) -> None:
    account_id = add_account(db)
    client_id = add_record(db, Client, account_id)
    appointment_id = add_appointment(db, account_id)
    links = {"client_id": client_id, "appointment_id": appointment_id}
    charge_id = add_charge(db, account_id, **links, source="auto")
    add_charge(db, account_id, **links, source="auto", status="void", voided_at=NOW)
    add_charge(db, account_id, **links)
    add_payment(db, account_id, charge_id)
    db.commit()

    def existing() -> list[tuple]:
        columns = "id, client_id, appointment_id, amount_agorot, status, voided_at"
        return [
            tuple(row)
            for query in (f"SELECT {columns} FROM charges", "SELECT * FROM payments")
            for row in connection.execute(text(f"{query} ORDER BY id"))
        ]

    before = existing()
    assert len(before) == 4

    command.downgrade(alembic_config(connection), "0004")
    columns = {column["name"] for column in inspect(connection).get_columns("charges")}
    assert "source" not in columns
    assert existing() == before

    command.upgrade(alembic_config(connection), "0005")
    assert existing() == before
    assert set(connection.scalars(text("SELECT source FROM charges"))) == {"manual"}


def test_deletion_migration_marks_cancelled_appointments(
    connection: Connection, db: Session
) -> None:
    account_id = add_account(db)
    earlier = NOW - timedelta(days=2)
    cancelled = {"status": "cancelled", "cancelled_at": earlier}
    scheduled_id = add_appointment(db, account_id)
    cancelled_id = add_appointment(db, account_id, **cancelled)
    deleted_id = add_appointment(db, account_id, **cancelled, deleted_at=NOW)
    charge_id = add_charge(db, account_id, appointment_id=cancelled_id, source="auto")
    add_payment(db, account_id, charge_id)
    db.commit()

    def existing() -> list[tuple]:
        columns = "id, starts_at, ends_at, status, cancelled_at, created_at, updated_at"
        return [
            tuple(row)
            for query in (
                f"SELECT {columns} FROM appointments",
                "SELECT * FROM charges",
                "SELECT * FROM payments",
            )
            for row in connection.execute(text(f"{query} ORDER BY id"))
        ]

    before = existing()
    assert len(before) == 5

    command.downgrade(alembic_config(connection), "0005")
    columns = {column["name"] for column in inspect(connection).get_columns("appointments")}
    assert "deleted_at" not in columns
    # Deleted appointments become cancelled ones, never scheduled ones.
    assert existing() == before

    command.upgrade(alembic_config(connection), "0006")
    assert existing() == before
    rows = connection.execute(text("SELECT id, deleted_at FROM appointments"))
    assert {row.id: row.deleted_at for row in rows} == {
        scheduled_id: None,
        cancelled_id: earlier,
        deleted_id: earlier,
    }


def test_database_refuses_two_active_automatic_charges(db: Session) -> None:
    account_id = add_account(db)
    links = {
        "client_id": add_record(db, Client, account_id),
        "appointment_id": add_appointment(db, account_id),
    }
    for _ in range(2):
        add_charge(db, account_id, **links)
        add_charge(db, account_id, **links, source="auto", status="void", voided_at=NOW)
    add_charge(db, account_id, **links, source="auto")
    other = links | {"client_id": add_record(db, Client, account_id)}
    add_charge(db, account_id, **other, source="auto")

    with pytest.raises(IntegrityError, match="uq_charges_active_auto"):
        add_charge(db, account_id, **links, source="auto")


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
        ({"deleted_at": NOW}, "ck_appointments_deleted_is_cancelled"),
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


VOIDABLE_CASES = [
    ({"amount_agorot": 0}, "amount_range"),
    ({"amount_agorot": 10_000_001}, "amount_range"),
    ({"status": "done"}, "status_valid"),
    ({"status": "void"}, "voided_at_matches_status"),
    ({"voided_at": NOW}, "voided_at_matches_status"),
]
DAY_1, DAY_2 = date(2026, 1, 1), date(2026, 1, 2)


@pytest.mark.parametrize(
    ("values", "constraint"),
    [
        *VOIDABLE_CASES,
        ({"period_start": DAY_1}, "period_complete"),
        ({"period_end": DAY_1}, "period_complete"),
        ({"period_start": DAY_2, "period_end": DAY_1}, "period_order"),
        ({"source": "other"}, "source_valid"),
        ({"source": "auto"}, "auto_has_appointment"),
    ],
)
def test_database_refuses_invalid_charges(
    db: Session, values: dict, constraint: str
) -> None:
    account_id = add_account(db)

    with pytest.raises(IntegrityError, match=f"ck_charges_{constraint}"):
        add_charge(db, account_id, **values)


@pytest.mark.parametrize(("values", "constraint"), VOIDABLE_CASES)
def test_database_refuses_invalid_payments(
    db: Session, values: dict, constraint: str
) -> None:
    account_id = add_account(db)
    charge_id = add_charge(db, account_id)

    with pytest.raises(IntegrityError, match=f"ck_payments_{constraint}"):
        add_payment(db, account_id, charge_id, **values)


@pytest.mark.parametrize("target", ["client", "service", "appointment"])
def test_database_refuses_a_charge_across_accounts(db: Session, target: str) -> None:
    a, b = add_account(db), add_account(db)
    links = {
        "client": lambda: add_record(db, Client, b),
        "service": lambda: add_record(db, Service, b),
        "appointment": lambda: add_appointment(db, b),
    }
    link = {f"{target}_id": links[target]()}
    add_charge(db, b, **link)

    with pytest.raises(IntegrityError, match=f"fk_charges_{target}_id_{target}s"):
        add_charge(db, a, **link)


def test_database_refuses_a_payment_across_accounts(db: Session) -> None:
    a, b = add_account(db), add_account(db)
    charge_id = add_charge(db, b)
    add_payment(db, b, charge_id)

    with pytest.raises(IntegrityError, match="fk_payments_charge_id_charges"):
        add_payment(db, a, charge_id)
