import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Client

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
FULL = {
    "name": "Dana Demo",
    "phone": "+972 (50) 000-0000",
    "email": "dana@example.com",
    "note": "Prefers mornings",
}


@pytest.fixture
def api(client: TestClient, register: Callable, login: Callable) -> TestClient:
    """The test client, logged in."""
    register()
    client.headers.update(login())
    return client


@pytest.fixture
def create(api: TestClient) -> Callable[..., dict]:
    def _create(**values: object) -> dict:
        response = api.post("/clients", json={"name": "Dana Demo"} | values)
        assert response.status_code == 201, response.text
        return response.json()

    return _create


def names(api: TestClient, **params: object) -> list[str]:
    response = api.get("/clients", params=params)
    assert response.status_code == 200, response.text
    return [item["name"] for item in response.json()]


def test_create_and_read(api: TestClient, create: Callable) -> None:
    created = create(**FULL)

    assert {field: created[field] for field in FULL} == FULL
    assert set(created) == {*FULL, "id", "archived_at", "created_at", "updated_at"}
    assert created["archived_at"] is None
    assert created["created_at"] == created["updated_at"]
    assert created["created_at"].endswith("Z")
    response = api.get(f"/clients/{created['id']}")
    assert response.status_code == 200
    assert response.json() == created


def test_only_the_name_is_required_and_values_are_normalized(create: Callable) -> None:
    created = create(name="  דנה  ", email="Dana@Example.COM")

    assert created["name"] == "דנה"
    assert created["email"] == "dana@example.com"
    assert created["phone"] is created["note"] is None


def test_two_clients_may_share_a_name(api: TestClient, create: Callable) -> None:
    assert create()["id"] != create()["id"]
    assert names(api) == ["Dana Demo", "Dana Demo"]


def test_update_changes_only_the_fields_sent(
    api: TestClient, create: Callable, db: Session
) -> None:
    created = create(**FULL)
    db.execute(update(Client).values(created_at=LONG_AGO, updated_at=LONG_AGO))
    db.commit()

    response = api.patch(
        f"/clients/{created['id']}", json={"name": "Noa Demo", "phone": None}
    )

    assert response.status_code == 200
    updated = response.json()
    assert updated == created | {
        "name": "Noa Demo",
        "phone": None,
        "created_at": "2020-01-01T00:00:00Z",
        "updated_at": updated["updated_at"],
    }
    assert datetime.fromisoformat(updated["updated_at"]) > LONG_AGO
    assert api.get(f"/clients/{created['id']}").json() == updated


def test_empty_update_changes_nothing(api: TestClient, create: Callable) -> None:
    created = create(**FULL)

    response = api.patch(f"/clients/{created['id']}", json={})

    assert response.status_code == 200
    assert response.json() == created


def test_archive_and_unarchive(api: TestClient, create: Callable, db: Session) -> None:
    created = create()
    create(name="Active Demo")
    url = f"/clients/{created['id']}"
    db.execute(update(Client).values(updated_at=LONG_AGO))
    db.commit()

    archived = api.post(f"{url}/archive")
    assert archived.status_code == 200
    assert archived.json()["archived_at"] == archived.json()["updated_at"]
    assert datetime.fromisoformat(archived.json()["updated_at"]) > LONG_AGO
    assert names(api) == ["Active Demo"]
    assert names(api, include_archived=True) == ["Active Demo", "Dana Demo"]
    # Archiving again keeps the first date, and the record can still be read.
    assert api.post(f"{url}/archive").json() == archived.json()
    assert api.get(url).json() == archived.json()

    db.execute(update(Client).values(updated_at=LONG_AGO))
    db.commit()
    unarchived = api.post(f"{url}/unarchive")
    assert unarchived.status_code == 200
    assert unarchived.json()["archived_at"] is None
    assert datetime.fromisoformat(unarchived.json()["updated_at"]) > LONG_AGO
    assert names(api) == ["Active Demo", "Dana Demo"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("name", ""),
        ("name", "   "),
        ("name", "x" * 101),
        ("name", "Dana\x00Demo"),
        ("name", None),
        ("name", 4242),
        ("phone", ""),
        ("phone", "050-CALL-ME"),
        ("phone", "٠٥٠١٢٣٤"),
        ("phone", "0" * 31),
        ("phone", 5012345),
        ("email", ""),
        ("email", "not-an-email"),
        ("note", "   "),
        ("note", "x" * 501),
        ("note", "bad\x00note"),
        ("account_id", "00000000-0000-0000-0000-000000000000"),
        ("birth_date", "2015-06-07"),
        ("archived_at", "2026-01-01T00:00:00Z"),
    ],
)
def test_invalid_values_are_refused_without_echo(
    api: TestClient, create: Callable, field: str, value: object
) -> None:
    created = create()
    url = f"/clients/{created['id']}"

    for response in (
        api.post("/clients", json={"name": "Demo"} | {field: value}),
        api.patch(url, json={field: value}),
    ):
        assert response.status_code == 422
        (error,) = response.json()["detail"]
        assert set(error) == {"field", "code"}
        assert error["field"] == field
        if value is not None and str(value).strip():
            assert str(value) not in response.text

    assert api.get(url).json() == created
    assert names(api) == ["Dana Demo"]


def test_name_is_required(api: TestClient) -> None:
    response = api.post("/clients", json={"phone": "050"})

    assert response.json() == {"detail": [{"field": "name", "code": "missing"}]}


def test_longest_values_are_accepted(create: Callable) -> None:
    create(name="ש" * 100, phone="0" * 30, note="ש" * 500)


def test_unknown_and_malformed_ids(api: TestClient) -> None:
    unknown = api.get(f"/clients/{uuid.uuid4()}")
    assert unknown.status_code == 404
    assert unknown.json() == {"detail": "Not found"}

    malformed = api.get("/clients/not-a-uuid")
    assert malformed.status_code == 422
    assert "not-a-uuid" not in malformed.text


def test_list_is_sorted_and_paginated(api: TestClient, create: Callable) -> None:
    for name in ("charlie", "Bravo", "alpha", "Delta"):
        create(name=name)

    assert names(api) == ["alpha", "Bravo", "charlie", "Delta"]
    assert names(api, limit=2) == ["alpha", "Bravo"]
    assert names(api, limit=2, offset=2) == ["charlie", "Delta"]
    assert names(api, offset=1_000_000) == []


def test_pages_do_not_overlap_when_names_are_equal(
    api: TestClient, create: Callable
) -> None:
    ids = {create()["id"] for _ in range(5)}

    pages = [
        api.get("/clients", params={"limit": 1, "offset": offset}).json()
        for offset in range(5)
    ]

    assert {page[0]["id"] for page in pages} == ids


def test_default_and_maximum_page_size(api: TestClient, db: Session) -> None:
    account_id = uuid.UUID(api.get("/me").json()["account"]["id"])
    db.add_all(
        Client(account_id=account_id, name="Demo", created_at=LONG_AGO, updated_at=LONG_AGO)
        for _ in range(101)
    )
    db.commit()

    assert len(names(api)) == 50
    assert len(names(api, limit=100)) == 100


@pytest.mark.parametrize(
    ("param", "value"),
    [
        ("limit", 0),
        ("limit", 101),
        ("limit", "many"),
        ("offset", -1),
        ("offset", 10**30),
        ("include_archived", "maybe"),
    ],
)
def test_invalid_list_parameters_are_refused(
    api: TestClient, param: str, value: object
) -> None:
    response = api.get("/clients", params={param: value})

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [param]


def test_personal_data_is_not_logged(
    api: TestClient, create: Callable, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)

    created = create(**FULL)
    api.patch(f"/clients/{created['id']}", json=FULL)
    api.post(f"/clients/{created['id']}/archive")

    assert f"Archived Client {created['id']}" in caplog.text
    for value in FULL.values():
        assert value not in caplog.text
