"""One account can never read or change another's data."""

import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, text

from app.config import get_settings
from app.security import AccessTokenClaims, create_access_token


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


RESOURCES = [
    ("clients", {"name": "Dana Demo", "phone": "050-0000000"}, {"name": "Changed"}),
    (
        "services",
        {"name": "Demo lesson", "default_price_agorot": 15_000},
        {"default_price_agorot": 0},
    ),
]


def all_rows(connection: Connection, table: str) -> list[tuple]:
    rows = connection.execute(text(f"SELECT * FROM {table} ORDER BY id"))
    return [tuple(row) for row in rows]


@pytest.mark.parametrize("archived", [False, True])
@pytest.mark.parametrize(("resource", "values", "changes"), RESOURCES)
def test_records_of_another_account_cannot_be_reached(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    resource: str,
    values: dict,
    changes: dict,
    archived: bool,
) -> None:
    _, b = two_accounts
    as_a, as_b = login("a@example.com"), login("b@example.com")
    own = client.post(f"/{resource}", json=values, headers=as_a).json()
    other = client.post(f"/{resource}", json=values, headers=as_b).json()
    if archived:
        # Otherwise a leaking "unarchive" would have nothing to change.
        client.post(f"/{resource}/{other['id']}/archive", headers=as_b)
    before = all_rows(connection, resource)
    assert len(before) == 2

    for method, action, body in (
        ("GET", "", None),
        ("PATCH", "", changes),
        ("PATCH", "", {}),
        ("POST", "/archive", None),
        ("POST", "/unarchive", None),
    ):
        refused, unknown = (
            client.request(
                method, f"/{resource}/{record_id}{action}", json=body, headers=as_a
            )
            for record_id in (other["id"], uuid.uuid4())
        )
        assert refused.status_code == unknown.status_code == 404
        assert refused.json() == unknown.json() == {"detail": "Not found"}

    listed = client.get(
        f"/{resource}",
        params={"include_archived": True, "account_id": b["account"]["id"]},
        headers=as_a,
    )
    assert [item["id"] for item in listed.json()] == [own["id"]]
    assert all_rows(connection, resource) == before


@pytest.mark.parametrize(("resource", "values", "changes"), RESOURCES)
def test_account_id_in_a_body_is_refused(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    resource: str,
    values: dict,
    changes: dict,
) -> None:
    _, b = two_accounts
    as_a = login("a@example.com")
    own = client.post(f"/{resource}", json=values, headers=as_a).json()
    before = all_rows(connection, resource)
    account = {"account_id": b["account"]["id"]}

    for response in (
        client.post(f"/{resource}", json=values | account, headers=as_a),
        client.patch(f"/{resource}/{own['id']}", json=changes | account, headers=as_a),
    ):
        assert response.status_code == 422
        assert response.json() == {
            "detail": [{"field": "account_id", "code": "extra_forbidden"}]
        }

    assert all_rows(connection, resource) == before


PERIOD = {"starts_at": "2026-03-10T08:00:00Z", "ends_at": "2026-03-10T09:00:00Z"}
DAY = {"from": "2026-03-10T00:00:00Z", "to": "2026-03-11T00:00:00Z"}


@pytest.mark.parametrize("cancelled", [False, True])
def test_appointments_of_another_account_cannot_be_reached(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    cancelled: bool,
) -> None:
    _, b = two_accounts
    as_a, as_b = login("a@example.com"), login("b@example.com")
    own = client.post("/appointments", json=PERIOD, headers=as_a).json()
    other = client.post("/appointments", json=PERIOD, headers=as_b).json()
    if cancelled:
        # Otherwise a leaking "uncancel" would have nothing to change.
        client.post(f"/appointments/{other['id']}/cancel", headers=as_b)
    before = all_rows(connection, "appointments")
    assert len(before) == 2

    for method, action, body in (
        ("GET", "", None),
        ("PATCH", "", {"title": "Changed"}),
        ("PATCH", "", {}),
        ("POST", "/cancel", None),
        ("POST", "/uncancel", None),
    ):
        refused, unknown = (
            client.request(
                method, f"/appointments/{record_id}{action}", json=body, headers=as_a
            )
            for record_id in (other["id"], uuid.uuid4())
        )
        assert refused.status_code == unknown.status_code == 404
        assert refused.json() == unknown.json() == {"detail": "Not found"}

    listed = client.get(
        "/appointments",
        params=DAY | {"include_cancelled": True, "account_id": b["account"]["id"]},
        headers=as_a,
    )
    assert [item["id"] for item in listed.json()] == [own["id"]]
    assert all_rows(connection, "appointments") == before


@pytest.mark.parametrize("archived", [False, True])
def test_service_of_another_account_cannot_be_used(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    archived: bool,
) -> None:
    as_a, as_b = login("a@example.com"), login("b@example.com")
    service = client.post(
        "/services", json={"name": "Demo", "default_price_agorot": 0}, headers=as_b
    ).json()
    if archived:
        # Must not answer 409, which would reveal that the service exists.
        client.post(f"/services/{service['id']}/archive", headers=as_b)
    own = client.post("/appointments", json=PERIOD, headers=as_a).json()
    before = all_rows(connection, "appointments")

    for service_id in (service["id"], str(uuid.uuid4())):
        body = {"service_id": service_id}
        for response in (
            client.post("/appointments", json=PERIOD | body, headers=as_a),
            client.patch(f"/appointments/{own['id']}", json=body, headers=as_a),
        ):
            assert response.status_code == 404
            assert response.json() == {"detail": "Not found"}

    assert all_rows(connection, "appointments") == before
