"""One account can never read another's data.

Step 1 has no endpoint that modifies account data. Write isolation is tested with the
first scoped business table.
"""

import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.security import AccessTokenClaims, create_access_token


@pytest.fixture
def two_accounts(register: Callable) -> tuple[dict, dict]:
    return (
        register(email="a@example.com", name="Account A"),
        register(email="b@example.com", name="Account B"),
    )


def test_each_account_sees_only_its_own_data(
    client: TestClient, login: Callable, two_accounts: tuple[dict, dict]
) -> None:
    a, b = two_accounts

    assert a["account"]["id"] != b["account"]["id"]
    assert client.get("/me", headers=login("a@example.com")).json() == a
    assert client.get("/me", headers=login("b@example.com")).json() == b


def test_account_id_sent_by_the_client_is_ignored(
    client: TestClient, login: Callable, two_accounts: tuple[dict, dict]
) -> None:
    a, b = two_accounts
    other_id = b["account"]["id"]

    response = client.get(
        "/me",
        params={"account_id": other_id},
        headers=login("a@example.com") | {"X-Account-Id": other_id},
    )

    assert response.json() == a


def test_token_pairing_a_user_with_another_account_is_refused(
    client: TestClient, two_accounts: tuple[dict, dict]
) -> None:
    a, b = two_accounts
    token = create_access_token(
        AccessTokenClaims(
            user_id=uuid.UUID(a["user"]["id"]), account_id=uuid.UUID(b["account"]["id"])
        ),
        get_settings().secret_key.get_secret_value(),
    )

    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
