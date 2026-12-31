"""Shared fixtures. Tests use a real PostgreSQL, in a database of their own."""

import os
import secrets
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from psycopg import sql
from sqlalchemy import Connection, Engine, text
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import build_engine, get_session
from app.main import app
from app.models import Appointment

# Set before anything reads the cached settings: from here on, every code path in the
# test process points to the "<POSTGRES_DB>_test" database and uses a throwaway key.
os.environ["SECRET_KEY"] = secrets.token_urlsafe(32)
os.environ["POSTGRES_DB"] = f"{Settings().postgres_db}_test"

PASSWORD = "demo-password-123"


def alembic_config(connection: Connection) -> Config:
    config = Config(Path(__file__).resolve().parents[1] / "alembic.ini")
    config.attributes["connection"] = connection
    return config


def _create_database_if_missing(settings: Settings) -> None:
    with psycopg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password.get_secret_value(),
        dbname="postgres",
        connect_timeout=5,
        autocommit=True,
    ) as connection:
        found = connection.execute(
            "SELECT 1 FROM pg_database WHERE datname = %s", [settings.postgres_db]
        ).fetchone()
        if found is None:
            connection.execute(
                sql.SQL("CREATE DATABASE {}").format(sql.Identifier(settings.postgres_db))
            )


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    settings = get_settings()
    if not settings.postgres_db.endswith("_test"):
        pytest.exit("Refusing to run: the database name does not end in _test")
    _create_database_if_missing(settings)
    engine = build_engine(settings.database_url)
    with engine.begin() as connection:
        command.upgrade(alembic_config(connection), "head")
    yield engine
    engine.dispose()


@pytest.fixture
def connection(engine: Engine) -> Iterator[Connection]:
    """A connection whose changes are all rolled back at the end of the test."""
    with engine.connect() as connection:
        transaction = connection.begin()
        yield connection
        transaction.rollback()


@pytest.fixture
def db(connection: Connection) -> Iterator[Session]:
    with Session(connection, join_transaction_mode="create_savepoint") as session:
        yield session


@pytest.fixture
def client(connection: Connection) -> Iterator[TestClient]:
    def session_per_request() -> Iterator[Session]:
        # A new session per request, as in production, so nothing is served from memory.
        with Session(
            connection, join_transaction_mode="create_savepoint", expire_on_commit=False
        ) as session:
            yield session

    app.dependency_overrides[get_session] = session_per_request
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def register(client: TestClient) -> Callable[..., dict]:
    def _register(email: str = "demo@example.com", name: str = "Demo Studio") -> dict:
        response = client.post(
            "/auth/register",
            json={"account_name": name, "email": email, "password": PASSWORD},
        )
        assert response.status_code == 201, response.text
        return response.json()

    return _register


@pytest.fixture
def login(client: TestClient) -> Callable[..., dict[str, str]]:
    """Log in and return the Authorization header."""

    def _login(email: str = "demo@example.com") -> dict[str, str]:
        response = client.post(
            "/auth/login", json={"email": email, "password": PASSWORD}
        )
        assert response.status_code == 200, response.text
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _login


@pytest.fixture
def api(client: TestClient, register: Callable, login: Callable) -> TestClient:
    """The test client, logged in."""
    register()
    client.headers.update(login())
    return client


@pytest.fixture
def legacy_id(api: TestClient, db: Session) -> str:
    """An appointment saved before the service was required: the API creates none now."""
    now = datetime.now(UTC)
    appointment = Appointment(
        account_id=uuid.UUID(api.get("/me").json()["account"]["id"]),
        starts_at=datetime(2026, 3, 10, 8, tzinfo=UTC),
        ends_at=datetime(2026, 3, 10, 9, tzinfo=UTC),
        created_at=now,
        updated_at=now,
    )
    db.add(appointment)
    db.commit()
    return str(appointment.id)


@pytest.fixture
def two_accounts(register: Callable) -> tuple[dict, dict]:
    return (
        register(email="a@example.com", name="Account A"),
        register(email="b@example.com", name="Account B"),
    )


@pytest.fixture
def count_rows(connection: Connection) -> Callable[[str], int]:
    def _count(table: str) -> int:
        return connection.scalar(text(f"SELECT count(*) FROM {table}"))

    return _count
