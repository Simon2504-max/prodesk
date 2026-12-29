import secrets
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import User
from app.security import AccessTokenClaims, create_access_token


def secret_key() -> str:
    return get_settings().secret_key.get_secret_value()


def claims_of(registered: dict) -> AccessTokenClaims:
    return AccessTokenClaims(
        user_id=uuid.UUID(registered["user"]["id"]),
        account_id=uuid.UUID(registered["account"]["id"]),
    )


def assert_refused(client: TestClient, headers: dict[str, str]) -> None:
    response = client.get("/me", headers=headers)

    assert response.status_code == 401
    assert response.json() == {"detail": "Not authenticated"}
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_me_returns_the_current_user_and_account(
    client: TestClient, register: Callable, login: Callable
) -> None:
    registered = register()

    response = client.get("/me", headers=login())

    assert response.status_code == 200
    assert response.json() == registered


@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer"}, {"Authorization": "Basic ZGVtbzpkZW1v"}],
)
def test_missing_token_is_refused(client: TestClient, headers: dict[str, str]) -> None:
    assert_refused(client, headers)


def test_tampered_token_is_refused(
    client: TestClient, register: Callable, login: Callable
) -> None:
    other = register(email="other@example.com")
    register()
    header, _, signature = login()["Authorization"].removeprefix("Bearer ").split(".")
    # Another user's payload under the original signature.
    payload = create_access_token(claims_of(other), secret_key()).split(".")[1]

    assert_refused(client, {"Authorization": f"Bearer {header}.{payload}.{signature}"})


def test_expired_token_is_refused(client: TestClient, register: Callable) -> None:
    claims = claims_of(register())
    now = datetime.now(UTC)
    still_valid = create_access_token(claims, secret_key(), now=now - timedelta(minutes=29))
    expired = create_access_token(claims, secret_key(), now=now - timedelta(minutes=31))

    response = client.get("/me", headers={"Authorization": f"Bearer {still_valid}"})
    assert response.status_code == 200
    assert_refused(client, {"Authorization": f"Bearer {expired}"})


def test_unsigned_token_is_refused(client: TestClient, register: Callable) -> None:
    claims = claims_of(register())
    token = jwt.encode(
        {
            "sub": str(claims.user_id),
            "account_id": str(claims.account_id),
            "exp": datetime.now(UTC) + timedelta(minutes=5),
        },
        None,
        algorithm="none",
    )

    assert_refused(client, {"Authorization": f"Bearer {token}"})


def test_token_signed_with_another_key_is_refused(
    client: TestClient, register: Callable
) -> None:
    token = create_access_token(claims_of(register()), secrets.token_urlsafe(32))

    assert_refused(client, {"Authorization": f"Bearer {token}"})


def test_token_of_a_deleted_user_is_refused(
    client: TestClient, register: Callable, login: Callable, db: Session
) -> None:
    registered = register()
    headers = login()
    db.execute(delete(User).where(User.id == uuid.UUID(registered["user"]["id"])))
    db.commit()

    assert_refused(client, headers)
