from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Service

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
DEMO = {"name": "Demo lesson", "default_price_agorot": 15_000}


@pytest.fixture
def api(client: TestClient, register: Callable, login: Callable) -> TestClient:
    """The test client, logged in."""
    register()
    client.headers.update(login())
    return client


@pytest.fixture
def create(api: TestClient) -> Callable[..., dict]:
    def _create(**values: object) -> dict:
        response = api.post("/services", json=DEMO | values)
        assert response.status_code == 201, response.text
        return response.json()

    return _create


def names(api: TestClient, **params: object) -> list[str]:
    response = api.get("/services", params=params)
    assert response.status_code == 200, response.text
    return [item["name"] for item in response.json()]


def test_create_and_read(api: TestClient, create: Callable) -> None:
    created = create(name="  Demo lesson ")

    assert {field: created[field] for field in DEMO} == DEMO
    assert set(created) == {*DEMO, "id", "archived_at", "created_at", "updated_at"}
    assert created["archived_at"] is None
    assert created["created_at"].endswith("Z")
    response = api.get(f"/services/{created['id']}")
    assert response.status_code == 200
    assert response.json() == created


@pytest.mark.parametrize("price", [0, 10_000_000])
def test_price_bounds_are_accepted(create: Callable, price: int) -> None:
    assert create(default_price_agorot=price)["default_price_agorot"] == price


def test_two_services_may_share_a_name(create: Callable) -> None:
    assert create()["id"] != create()["id"]


def test_update_changes_only_the_fields_sent(
    api: TestClient, create: Callable, db: Session
) -> None:
    url = f"/services/{create()['id']}"
    db.execute(update(Service).values(updated_at=LONG_AGO))
    db.commit()

    response = api.patch(url, json={"default_price_agorot": 0})

    assert response.status_code == 200
    updated = response.json()
    assert updated["name"] == DEMO["name"]
    assert updated["default_price_agorot"] == 0
    assert datetime.fromisoformat(updated["updated_at"]) > LONG_AGO
    assert api.get(url).json() == updated
    assert api.patch(url, json={}).json() == updated


def test_archive_and_unarchive(api: TestClient, create: Callable) -> None:
    url = f"/services/{create()['id']}"
    create(name="Active demo")

    archived = api.post(f"{url}/archive")
    assert archived.status_code == 200
    assert archived.json()["archived_at"].endswith("Z")
    assert api.post(f"{url}/archive").json() == archived.json()
    assert names(api) == ["Active demo"]
    assert names(api, include_archived=True) == ["Active demo", "Demo lesson"]

    unarchived = api.post(f"{url}/unarchive")
    assert unarchived.status_code == 200
    assert unarchived.json()["archived_at"] is None
    assert names(api) == ["Active demo", "Demo lesson"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("name", " "),
        ("name", "x" * 101),
        ("name", None),
        ("default_price_agorot", -1),
        ("default_price_agorot", 10_000_001),
        ("default_price_agorot", 10**30),
        ("default_price_agorot", 150.0),
        ("default_price_agorot", 150.5),
        ("default_price_agorot", "15000"),
        ("default_price_agorot", True),
        ("default_price_agorot", None),
        ("account_id", "00000000-0000-0000-0000-000000000000"),
        ("currency", "ILS"),
    ],
)
def test_invalid_values_are_refused(
    api: TestClient, create: Callable, field: str, value: object
) -> None:
    created = create()
    url = f"/services/{created['id']}"

    for response in (
        api.post("/services", json=DEMO | {field: value}),
        api.patch(url, json={field: value}),
    ):
        assert response.status_code == 422
        (error,) = response.json()["detail"]
        assert set(error) == {"field", "code"}
        assert error["field"] == field

    assert api.get(url).json() == created
    assert names(api) == ["Demo lesson"]


@pytest.mark.parametrize("field", ["name", "default_price_agorot"])
def test_fields_are_required(api: TestClient, field: str) -> None:
    body = {key: value for key, value in DEMO.items() if key != field}

    response = api.post("/services", json=body)

    assert response.json() == {"detail": [{"field": field, "code": "missing"}]}


def test_list_is_sorted_and_paginated(api: TestClient, create: Callable) -> None:
    for name in ("charlie", "Bravo", "alpha"):
        create(name=name)

    assert names(api, limit=2) == ["alpha", "Bravo"]
    assert names(api, limit=2, offset=2) == ["charlie"]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}])
def test_invalid_page_is_refused(api: TestClient, params: dict[str, int]) -> None:
    assert api.get("/services", params=params).status_code == 422
