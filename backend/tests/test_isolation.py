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
    rows = connection.execute(text(f"SELECT * FROM {table}"))
    return sorted((tuple(row) for row in rows), key=str)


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


def add_appointment(client: TestClient, headers: dict) -> dict:
    """With a service of its own."""
    body = {"name": "Demo", "default_price_agorot": 15_000}
    service = client.post("/services", json=body, headers=headers).json()
    body = PERIOD | {"service_id": service["id"]}
    response = client.post("/appointments", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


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
    own, other = add_appointment(client, as_a), add_appointment(client, as_b)
    if cancelled:
        # Otherwise a leaking "uncancel" would have nothing to change.
        client.post(f"/appointments/{other['id']}/cancel", headers=as_b)
    before = all_rows(connection, "appointments")
    assert len(before) == 2

    for method, action, body in (
        ("GET", "", None),
        ("PATCH", "", {"title": "Changed"}),
        ("PATCH", "", {}),
        ("DELETE", "", None),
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
    own = add_appointment(client, as_a)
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


def test_attendees_of_another_account_cannot_be_reached(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
) -> None:
    as_a, as_b = login("a@example.com"), login("b@example.com")
    a_client, b_client, b_other = (
        client.post("/clients", json={"name": "Demo"}, headers=headers).json()["id"]
        for headers in (as_a, as_b, as_b)
    )
    # B's archived client must not answer 409, which would reveal that it exists.
    client.post(f"/clients/{b_other}/archive", headers=as_b)

    a_session, b_session = add_appointment(client, as_a), add_appointment(client, as_b)
    a_url, b_url = (f"/appointments/{one['id']}" for one in (a_session, b_session))
    for url, client_id, headers in ((a_url, a_client, as_a), (b_url, b_client, as_b)):
        response = client.post(
            f"{url}/attendees", json={"client_id": client_id}, headers=headers
        )
        assert response.status_code == 201
    # Each booking created a charge, which no attempt may void, change or add to.
    tables = ("appointments", "appointment_attendees", "clients", "charges")
    before = [all_rows(connection, table) for table in tables]
    assert [len(rows) for rows in before] == [2, 2, 3, 2]

    present, absent = {"attendance": "present"}, {"attendance": "absent"}
    unknown = str(uuid.uuid4())
    attempts = [
        ("POST", f"{b_url}/attendees", {"client_id": a_client}),
        ("POST", f"{b_url}/attendees", {"client_id": b_client}),
        ("PATCH", f"{b_url}/attendees/{b_client}", present),
        ("PATCH", f"{b_url}/attendees/{b_client}", absent),
        ("DELETE", f"{b_url}/attendees/{b_client}", None),
        ("DELETE", b_url, None),
        ("POST", f"{b_url}/cancel", None),
        ("POST", f"{b_url}/uncancel", None),
        ("PATCH", b_url, {"service_id": a_session["service_id"]}),
        ("PATCH", b_url, {"service_id": b_session["service_id"]}),
        ("PATCH", b_url, {"starts_at": "2020-01-01T08:00:00Z"}),
    ]
    for client_id in (b_client, b_other, unknown):
        attempts += [
            ("POST", f"{a_url}/attendees", {"client_id": client_id}),
            ("PATCH", f"{a_url}/attendees/{client_id}", present),
            ("PATCH", f"{a_url}/attendees/{client_id}", absent),
            ("DELETE", f"{a_url}/attendees/{client_id}", None),
        ]
    for method, url, body in attempts:
        response = client.request(method, url, json=body, headers=as_a)
        assert response.status_code == 404, (method, url)
        assert response.json() == {"detail": "Not found"}

    assert [all_rows(connection, table) for table in tables] == before

    # What A does in its own session never reaches B's charge.
    b_charges = client.get("/charges", headers=as_b).json()
    client.post(f"{a_url}/cancel", headers=as_a)
    client.post(f"{a_url}/uncancel", headers=as_a)
    everything = {"include_void": True}
    assert client.get("/charges", params=everything, headers=as_b).json() == b_charges
    listed = client.get("/charges", params=everything, headers=as_a).json()
    assert [charge["client_id"] for charge in listed] == [a_client, a_client]
    client.delete(a_url, headers=as_a)
    assert client.get("/charges", params=everything, headers=as_b).json() == b_charges
    assert client.get(b_url, headers=as_b).status_code == 200


def add_charge(client: TestClient, headers: dict, **values: object) -> dict:
    body = {"name": "Demo"}
    client_id = client.post("/clients", json=body, headers=headers).json()["id"]
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}
    response = client.post("/charges", json=body | values, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize("void", [False, True])
def test_charges_of_another_account_cannot_be_reached(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    void: bool,
) -> None:
    _, b = two_accounts
    as_a, as_b = login("a@example.com"), login("b@example.com")
    own, other = add_charge(client, as_a), add_charge(client, as_b)
    if void:
        # Must not answer 409, which would reveal that the charge exists.
        client.post(f"/charges/{other['id']}/void", headers=as_b)
    before = all_rows(connection, "charges")
    assert len(before) == 2

    for method, action, body in (
        ("GET", "", None),
        ("PATCH", "", {"description": "Changed"}),
        ("PATCH", "", {}),
        ("POST", "/void", None),
    ):
        refused, unknown = (
            client.request(
                method, f"/charges/{charge_id}{action}", json=body, headers=as_a
            )
            for charge_id in (other["id"], uuid.uuid4())
        )
        assert refused.status_code == unknown.status_code == 404
        assert refused.json() == unknown.json() == {"detail": "Not found"}

    everything = {"include_void": True, "account_id": b["account"]["id"]}
    for params, expected in (
        (everything, [own["id"]]),
        (everything | {"client_id": other["client_id"]}, []),
    ):
        listed = client.get("/charges", params=params, headers=as_a)
        assert [item["id"] for item in listed.json()] == expected
    assert all_rows(connection, "charges") == before


@pytest.mark.parametrize("closed", [False, True])
def test_records_of_another_account_cannot_be_charged(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    closed: bool,
) -> None:
    as_a, as_b = login("a@example.com"), login("b@example.com")
    own = add_charge(client, as_a)
    others = {}
    session = add_appointment(client, as_b)
    person = client.post("/clients", json={"name": "Demo"}, headers=as_b).json()
    for field, resource, record_id, close in (
        ("client_id", "clients", person["id"], "archive"),
        ("service_id", "services", session["service_id"], "archive"),
        ("appointment_id", "appointments", session["id"], "cancel"),
    ):
        if closed:
            # Must not answer 409, which would reveal that the record exists.
            response = client.post(f"/{resource}/{record_id}/{close}", headers=as_b)
            assert response.status_code == 200
        others[field] = record_id
    tables = ("clients", "services", "appointments", "charges")
    before = [all_rows(connection, table) for table in tables]

    for field, record_id in others.items():
        for sent in (record_id, str(uuid.uuid4())):
            body = {
                "client_id": own["client_id"],
                "description": "Demo",
                "amount_agorot": 15_000,
            }
            response = client.post("/charges", json=body | {field: sent}, headers=as_a)
            assert response.status_code == 404
            assert response.json() == {"detail": "Not found"}

    assert [all_rows(connection, table) for table in tables] == before


PAYMENT = {"amount_agorot": 5_000, "paid_on": "2026-01-10"}


@pytest.mark.parametrize("void", [False, True])
def test_payments_of_another_account_cannot_be_reached(
    client: TestClient,
    login: Callable,
    two_accounts: tuple[dict, dict],
    connection: Connection,
    void: bool,
) -> None:
    as_a, as_b = login("a@example.com"), login("b@example.com")
    own, other = add_charge(client, as_a), add_charge(client, as_b)
    payment = client.post(
        f"/charges/{other['id']}/payments", json=PAYMENT, headers=as_b
    ).json()
    if void:
        # B's void records must not answer 200 or 409, which would reveal them.
        client.post(f"/payments/{payment['id']}/void", headers=as_b)
        client.post(f"/charges/{other['id']}/void", headers=as_b)
    before = [all_rows(connection, table) for table in ("charges", "payments")]
    assert [len(rows) for rows in before] == [2, 1]

    for path, body in (
        ("/charges/{}/payments", PAYMENT),
        # More than remains: must not answer 409 either.
        ("/charges/{}/payments", PAYMENT | {"amount_agorot": 10_000_000}),
    ):
        for charge_id in (other["id"], uuid.uuid4()):
            response = client.post(path.format(charge_id), json=body, headers=as_a)
            assert response.status_code == 404
            assert response.json() == {"detail": "Not found"}
    for payment_id in (payment["id"], uuid.uuid4()):
        response = client.post(f"/payments/{payment_id}/void", headers=as_a)
        assert response.status_code == 404
        assert response.json() == {"detail": "Not found"}

    assert client.get(f"/charges/{own['id']}", headers=as_a).json()["payments"] == []
    after = [all_rows(connection, table) for table in ("charges", "payments")]
    assert after == before


def test_upcoming_amounts_never_mix_accounts(
    client: TestClient, login: Callable, two_accounts: tuple[dict, dict]
) -> None:
    as_a, as_b = login("a@example.com"), login("b@example.com")
    add_charge(client, as_a, due_date="2999-01-01")
    add_charge(client, as_b, due_date="2020-01-01")

    for headers, due_now, upcoming in ((as_a, 0, 15_000), (as_b, 15_000, 0)):
        (row,) = client.get("/balances", headers=headers).json()
        assert (row["due_now_agorot"], row["upcoming_agorot"]) == (due_now, upcoming)
        (charge,) = client.get("/charges", headers=headers).json()
        assert charge["upcoming"] is (upcoming > 0)


def test_balances_never_mix_accounts(
    client: TestClient, login: Callable, two_accounts: tuple[dict, dict]
) -> None:
    _, b = two_accounts
    as_a, as_b = login("a@example.com"), login("b@example.com")
    due = {"due_date": "2020-01-01"}
    own, other = add_charge(client, as_a, **due), add_charge(client, as_b, **due)
    for charge, headers, amount in ((own, as_a, 1_000), (other, as_b, 2_000)):
        response = client.post(
            f"/charges/{charge['id']}/payments",
            json=PAYMENT | {"amount_agorot": amount},
            headers=headers,
        )
        assert response.status_code == 201

    for charge, headers, paid in ((own, as_a, 1_000), (other, as_b, 2_000)):
        response = client.get(
            "/balances", params={"account_id": b["account"]["id"]}, headers=headers
        )
        assert response.json() == [
            {
                "client_id": charge["client_id"],
                "client_name": "Demo",
                "total_due_agorot": 15_000,
                "total_paid_agorot": paid,
                "remaining_agorot": 15_000 - paid,
                "overdue_agorot": 15_000 - paid,
                "due_now_agorot": 15_000 - paid,
                "upcoming_agorot": 0,
                "active_charge_count": 1,
            }
        ]
