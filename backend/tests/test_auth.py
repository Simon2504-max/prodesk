import logging
from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User
from tests.conftest import PASSWORD


def body(**changes: str) -> dict[str, str]:
    values = {
        "account_name": "Demo Studio",
        "email": "demo@example.com",
        "password": PASSWORD,
    }
    return values | changes


def test_register_creates_account_and_user(client: TestClient, db: Session) -> None:
    response = client.post(
        "/auth/register", json=body(account_name="  Demo Studio ", email="Demo@Example.com")
    )

    assert response.status_code == 201
    data = response.json()
    assert data["user"]["email"] == "demo@example.com"
    assert data["account"]["name"] == "Demo Studio"
    assert set(data["user"]) == {"id", "email", "created_at"}

    user = db.scalars(select(User)).one()
    assert str(user.id) == data["user"]["id"]
    assert str(user.account_id) == data["account"]["id"]
    assert user.password_hash.startswith("$argon2id$")


def test_timestamps_are_aware_and_in_utc(register: Callable, db: Session) -> None:
    data = register()

    user = db.scalars(select(User)).one()
    assert user.created_at.utcoffset() == timedelta(0)
    assert user.account.created_at.utcoffset() == timedelta(0)
    assert data["user"]["created_at"].endswith("Z")


def test_duplicate_email_is_refused_whatever_the_case(
    client: TestClient, register: Callable, count_rows: Callable
) -> None:
    register()

    response = client.post("/auth/register", json=body(email="DEMO@example.com"))

    assert response.status_code == 409
    assert response.json() == {"detail": "Registration failed"}
    # No account is left behind without a user.
    assert count_rows("users") == 1
    assert count_rows("accounts") == 1


@pytest.mark.parametrize(
    ("password", "code"),
    [("short-pwd", "too_short"), ("x" * 129, "too_long")],
)
def test_password_length_is_checked_without_echoing_it(
    client: TestClient, count_rows: Callable, password: str, code: str
) -> None:
    response = client.post("/auth/register", json=body(password=password))

    assert response.status_code == 422
    assert response.json() == {"detail": [{"field": "password", "code": code}]}
    assert password not in response.text
    assert count_rows("users") == 0


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"email": "not-an-email"}, "email"),
        ({"account_name": "   "}, "account_name"),
        ({"account_name": "Demo\x00Studio"}, "account_name"),
        ({"account_id": "00000000-0000-0000-0000-000000000000"}, "account_id"),
    ],
)
def test_register_refuses_invalid_fields(
    client: TestClient, changes: dict[str, str], field: str
) -> None:
    response = client.post("/auth/register", json=body(**changes))

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]


def test_malformed_json_gets_a_generic_error(client: TestClient) -> None:
    response = client.post(
        "/auth/login",
        content='{"password": "demo-password-123",',
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 422
    assert response.json() == {"detail": [{"field": "body", "code": "json_invalid"}]}


def test_login_returns_a_bearer_token(client: TestClient, register: Callable) -> None:
    register()

    response = client.post(
        "/auth/login", json={"email": "Demo@Example.com", "password": PASSWORD}
    )

    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    assert response.json()["access_token"]


def test_login_failures_are_identical(client: TestClient, register: Callable) -> None:
    register()

    wrong_password = client.post(
        "/auth/login", json={"email": "demo@example.com", "password": "wrong"}
    )
    unknown_email = client.post(
        "/auth/login", json={"email": "unknown@example.com", "password": PASSWORD}
    )

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json() == {"detail": "Invalid credentials"}


def test_passwords_tokens_and_emails_are_not_logged(
    client: TestClient,
    register: Callable,
    login: Callable,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)

    register()
    token = login()["Authorization"].removeprefix("Bearer ")
    client.get("/me", headers={"Authorization": f"Bearer {token}x"})
    client.post("/auth/register", json=body())
    client.post("/auth/login", json={"email": "demo@example.com", "password": "wrong-one"})

    assert "Login failed" in caplog.text
    for secret in (PASSWORD, "wrong-one", token, "demo@example.com"):
        assert secret not in caplog.text
