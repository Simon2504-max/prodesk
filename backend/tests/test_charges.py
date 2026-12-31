import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app import charges
from app.models import Charge

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
CONFLICT = {"detail": "Conflict"}
NOT_FOUND = {"detail": "Not found"}
JANUARY = {"period_start": "2026-01-01", "period_end": "2026-01-31"}


@pytest.fixture
def client_id(api: TestClient) -> str:
    return api.post("/clients", json={"name": "Dana Demo"}).json()["id"]


@pytest.fixture
def create(api: TestClient, client_id: str) -> Callable[..., dict]:
    def _create(**values: object) -> dict:
        body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}
        response = api.post("/charges", json=body | values)
        assert response.status_code == 201, response.text
        return response.json()

    return _create


@pytest.fixture
def service_id(api: TestClient) -> str:
    body = {"name": "Demo lesson", "default_price_agorot": 15_000}
    return api.post("/services", json=body).json()["id"]


@pytest.fixture
def appointment_id(api: TestClient, service_id: str) -> str:
    body = {
        "service_id": service_id,
        "starts_at": "2026-03-10T08:00:00Z",
        "ends_at": "2026-03-10T09:00:00Z",
    }
    return api.post("/appointments", json=body).json()["id"]


@pytest.fixture
def at(monkeypatch: pytest.MonkeyPatch) -> Callable[[datetime], None]:
    """Set the clock used by the charge rules."""

    def _at(now: datetime) -> None:
        monkeypatch.setattr(charges, "utc_now", lambda: now)

    return _at


def listed(api: TestClient, **params: object) -> list[str]:
    response = api.get("/charges", params=params)
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()]


def test_create_and_read(api: TestClient, create: Callable, client_id: str) -> None:
    created = create(description="  שיעור  ")

    assert created == {
        "id": created["id"],
        "client_id": client_id,
        "service_id": None,
        "appointment_id": None,
        "description": "שיעור",
        "amount_agorot": 15_000,
        "paid_agorot": 0,
        "remaining_agorot": 15_000,
        "payment_status": "unpaid",
        "overdue": False,
        "upcoming": False,
        "appointment_deleted": False,
        "due_date": None,
        "period_start": None,
        "period_end": None,
        "source": "manual",
        "status": "active",
        "voided_at": None,
        "created_at": created["created_at"],
        "updated_at": created["created_at"],
    }
    assert datetime.fromisoformat(created["created_at"]).utcoffset() == timedelta(0)
    response = api.get(f"/charges/{created['id']}")
    assert response.status_code == 200
    assert response.json().items() >= created.items()


def test_monthly_and_per_session_charges(
    create: Callable, service_id: str, appointment_id: str
) -> None:
    monthly = JANUARY | {"due_date": "2026-01-10"}
    session = {"service_id": service_id, "appointment_id": appointment_id}

    assert create(**monthly).items() >= monthly.items()
    assert create(**session).items() >= session.items()


def test_a_cancelled_appointment_can_be_charged(
    api: TestClient, create: Callable, appointment_id: str
) -> None:
    api.post(f"/appointments/{appointment_id}/cancel")

    assert create(appointment_id=appointment_id)["appointment_id"] == appointment_id


def test_a_deleted_appointment_cannot_be_charged(
    api: TestClient, client_id: str, appointment_id: str
) -> None:
    api.delete(f"/appointments/{appointment_id}")
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    response = api.post("/charges", json=body | {"appointment_id": appointment_id})

    assert response.status_code == 404
    assert response.json() == {"detail": "Not found"}


def test_period_of_one_day_is_accepted(create: Callable) -> None:
    create(period_start="2026-01-01", period_end="2026-01-01")


@pytest.mark.parametrize("amount", [1, 10_000_000])
def test_amount_limits_are_accepted(create: Callable, amount: int) -> None:
    assert create(amount_agorot=amount)["amount_agorot"] == amount


INVALID_VALUES = [
    *(("amount_agorot", v) for v in (0, -1, 10_000_001, 10**30, 150.0, 1.5, "150", True, None)),
    *(("description", v) for v in ("", "   ", "x" * 201, "a\x00b", 5, None)),
    *(
        (field, v)
        for field in ("due_date", "period_start", "period_end")
        for v in ("2026-02-30", "10/01/2026", "2026-01-10T00:00:00", "", 0, 1767225600, True)
    ),
]


@pytest.mark.parametrize(("field", "value"), INVALID_VALUES)
def test_invalid_values_are_refused(
    api: TestClient, create: Callable, client_id: str, field: str, value: object
) -> None:
    created = create()
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    for response in (
        api.post("/charges", json=body | {field: value}),
        api.patch(f"/charges/{created['id']}", json={field: value}),
    ):
        assert response.status_code == 422
        assert [error.keys() for error in response.json()["detail"]] == [{"field", "code"}]
        assert response.json()["detail"][0]["field"] == field
    assert listed(api) == [created["id"]]
    assert api.get(f"/charges/{created['id']}").json().items() >= created.items()


@pytest.mark.parametrize("field", ["client_id", "service_id", "appointment_id"])
@pytest.mark.parametrize("value", ["not-an-id", 5])
def test_invalid_ids_are_refused(
    api: TestClient, client_id: str, field: str, value: object
) -> None:
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    response = api.post("/charges", json=body | {field: value})

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]


def test_required_fields(api: TestClient) -> None:
    response = api.post("/charges", json={})

    assert response.status_code == 422
    assert response.json() == {
        "detail": [
            {"field": field, "code": "missing"}
            for field in ("client_id", "description", "amount_agorot")
        ]
    }


@pytest.mark.parametrize(
    ("period", "field", "code"),
    [
        ({"period_start": "2026-01-01"}, "period_end", "period_incomplete"),
        ({"period_end": "2026-01-31"}, "period_start", "period_incomplete"),
        (
            {"period_start": "2026-01-02", "period_end": "2026-01-01"},
            "period_end",
            "period_reversed",
        ),
    ],
)
def test_invalid_periods_are_refused(
    api: TestClient, create: Callable, client_id: str, period: dict, field: str, code: str
) -> None:
    created = create()
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    for response in (
        api.post("/charges", json=body | period),
        api.patch(f"/charges/{created['id']}", json=period),
    ):
        assert response.status_code == 422
        assert response.json() == {"detail": [{"field": field, "code": code}]}
    assert listed(api) == [created["id"]]


@pytest.mark.parametrize(
    "field",
    [
        "account_id",
        "source",
        "status",
        "voided_at",
        "paid_agorot",
        "payment_status",
        "overdue",
    ],
)
def test_unknown_fields_are_refused(
    api: TestClient, create: Callable, client_id: str, field: str
) -> None:
    created = create()
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    for response in (
        api.post("/charges", json=body | {field: "private value"}),
        api.patch(f"/charges/{created['id']}", json={field: "private value"}),
    ):
        assert response.status_code == 422
        assert response.json() == {"detail": [{"field": field, "code": "extra_forbidden"}]}


@pytest.mark.parametrize("field", ["client_id", "service_id", "appointment_id"])
def test_links_cannot_be_changed(api: TestClient, create: Callable, field: str) -> None:
    created = create()

    response = api.patch(f"/charges/{created['id']}", json={field: str(uuid.uuid4())})

    assert response.status_code == 422
    assert response.json() == {"detail": [{"field": field, "code": "extra_forbidden"}]}


def test_update_changes_only_the_fields_sent(
    api: TestClient, create: Callable, db: Session
) -> None:
    created = create(**JANUARY, due_date="2020-01-10")
    assert created["overdue"] is True
    url = f"/charges/{created['id']}"
    db.execute(update(Charge).values(updated_at=LONG_AGO))
    db.commit()
    changes = {
        "description": "Changed",
        "amount_agorot": 20_000,
        "due_date": None,
        "period_end": "2026-01-15",
    }

    response = api.patch(url, json=changes)

    assert response.status_code == 200
    updated = response.json()
    assert updated == created | changes | {
        "remaining_agorot": 20_000,
        "overdue": False,
        "updated_at": updated["updated_at"],
    }
    assert datetime.fromisoformat(updated["updated_at"]) > LONG_AGO
    # Without any change, updated_at is kept as well.
    assert api.patch(url, json={}).json() == updated
    assert api.get(url).json().items() >= updated.items()


def test_period_changes_are_checked_against_the_stored_period(
    api: TestClient, create: Callable
) -> None:
    created = create(**JANUARY)
    url = f"/charges/{created['id']}"

    for changes in (
        {"period_start": "2026-02-01"},
        {"period_end": "2025-12-31"},
        {"period_start": None},
        {"period_end": None},
    ):
        assert api.patch(url, json=changes).status_code == 422
    assert api.get(url).json().items() >= created.items()
    cleared = api.patch(url, json={"period_start": None, "period_end": None})
    assert cleared.status_code == 200
    assert cleared.json()["period_start"] is cleared.json()["period_end"] is None


@pytest.mark.parametrize("resource", ["clients", "services"])
def test_archived_records_are_refused_for_new_charges_only(
    api: TestClient, create: Callable, client_id: str, service_id: str, resource: str
) -> None:
    created = create(service_id=service_id)
    archived = {"clients": client_id, "services": service_id}[resource]
    api.post(f"/{resource}/{archived}/archive")
    body = {
        "client_id": client_id,
        "service_id": service_id,
        "description": "Demo",
        "amount_agorot": 15_000,
    }

    response = api.post("/charges", json=body)

    assert response.status_code == 409
    assert response.json() == CONFLICT
    assert listed(api) == [created["id"]]
    changed = api.patch(f"/charges/{created['id']}", json={"description": "Changed"})
    assert changed.status_code == 200


@pytest.mark.parametrize("field", ["client_id", "service_id", "appointment_id"])
def test_unknown_links_are_refused(api: TestClient, client_id: str, field: str) -> None:
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}

    response = api.post("/charges", json=body | {field: str(uuid.uuid4())})

    assert response.status_code == 404
    assert response.json() == NOT_FOUND
    assert listed(api) == []


def test_unknown_charge(api: TestClient) -> None:
    url = f"/charges/{uuid.uuid4()}"

    for response in (
        api.get(url),
        api.patch(url, json={"description": "Changed"}),
        api.post(f"{url}/void"),
    ):
        assert response.status_code == 404
        assert response.json() == NOT_FOUND


def test_void(api: TestClient, create: Callable) -> None:
    created = create(due_date="2020-01-01")
    url = f"/charges/{created['id']}"
    assert created["overdue"] is True

    response = api.post(f"{url}/void")

    assert response.status_code == 200
    voided = response.json()
    assert voided["voided_at"] is not None
    assert voided == created | {
        "status": "void",
        "voided_at": voided["voided_at"],
        "updated_at": voided["voided_at"],
        "overdue": False,
    }
    # Repeating it keeps the first date.
    repeated = api.post(f"{url}/void")
    assert repeated.status_code == 200
    assert repeated.json() == voided
    for changes in ({"description": "Changed"}, {}):
        refused = api.patch(url, json=changes)
        assert refused.status_code == 409
        assert refused.json() == CONFLICT
    assert api.get(url).json().items() >= voided.items()


@pytest.mark.parametrize(
    ("due_date", "overdue"),
    [("2026-07-14", True), ("2026-07-15", False), ("2026-07-16", False), (None, False)],
)
def test_overdue_starts_the_day_after_the_due_date(
    api: TestClient, create: Callable, at: Callable, due_date: str | None, overdue: bool
) -> None:
    at(datetime(2026, 7, 15, 12, tzinfo=UTC))

    created = create(due_date=due_date)

    assert created["overdue"] is overdue
    assert api.get(f"/charges/{created['id']}").json()["overdue"] is overdue
    assert listed(api, overdue=True) == ([created["id"]] if overdue else [])


@pytest.mark.parametrize(
    ("now", "today"),
    [
        # +02:00 in winter, +03:00 in summer.
        (datetime(2026, 1, 15, 21, 59, tzinfo=UTC), date(2026, 1, 15)),
        (datetime(2026, 1, 15, 22, 0, tzinfo=UTC), date(2026, 1, 16)),
        (datetime(2026, 7, 15, 20, 59, tzinfo=UTC), date(2026, 7, 15)),
        (datetime(2026, 7, 15, 21, 0, tzinfo=UTC), date(2026, 7, 16)),
    ],
)
def test_overdue_uses_the_date_in_israel(
    create: Callable, at: Callable, now: datetime, today: date
) -> None:
    at(now)

    assert create(due_date=str(today))["overdue"] is False
    assert create(due_date=str(today - timedelta(days=1)))["overdue"] is True


@pytest.mark.parametrize(
    ("now", "today"),
    [
        (datetime(2026, 1, 15, 21, 59, tzinfo=UTC), date(2026, 1, 15)),
        (datetime(2026, 1, 15, 22, 0, tzinfo=UTC), date(2026, 1, 16)),
        (datetime(2026, 7, 15, 20, 59, tzinfo=UTC), date(2026, 7, 15)),
        (datetime(2026, 7, 15, 21, 0, tzinfo=UTC), date(2026, 7, 16)),
    ],
)
def test_upcoming_starts_tomorrow_in_israel(
    api: TestClient, create: Callable, at: Callable, now: datetime, today: date
) -> None:
    at(now)
    tomorrow = create(due_date=str(today + timedelta(days=1)))

    assert tomorrow["upcoming"] is True
    assert api.get(f"/charges/{tomorrow['id']}").json()["upcoming"] is True
    for due_date in (str(today), str(today - timedelta(days=1)), None):
        assert create(due_date=due_date)["upcoming"] is False
    # Only the date counts, even once the charge is paid or void.
    payment = {"amount_agorot": tomorrow["amount_agorot"], "paid_on": str(today)}
    assert api.post(f"/charges/{tomorrow['id']}/payments", json=payment).status_code == 201
    void = create(due_date=str(today + timedelta(days=1)))
    api.post(f"/charges/{void['id']}/void")
    shown = api.get("/charges", params={"include_void": True}).json()
    assert {c["id"] for c in shown if c["upcoming"]} == {tomorrow["id"], void["id"]}


def test_list_is_sorted_by_due_date_then_id(api: TestClient, create: Callable) -> None:
    undated = [create()["id"] for _ in range(2)]
    late = [create(due_date="2026-02-01")["id"] for _ in range(2)]
    early = [create(due_date="2026-01-01")["id"] for _ in range(2)]
    expected = sorted(early) + sorted(late) + sorted(undated)

    assert listed(api) == expected
    pages = [listed(api, limit=2, offset=offset) for offset in (0, 2, 4, 6)]
    assert pages == [expected[:2], expected[2:4], expected[4:], []]


def test_list_filters(api: TestClient, create: Callable) -> None:
    other = api.post("/clients", json={"name": "Noa Demo"}).json()["id"]
    first = create(due_date="2026-01-01")["id"]
    second = create(due_date="2026-01-31", client_id=other)["id"]
    undated = create()["id"]
    void = create(due_date="2026-01-15")["id"]
    api.post(f"/charges/{void}/void")

    assert listed(api) == [first, second, undated]
    assert listed(api, include_void=True) == [first, void, second, undated]
    assert listed(api, client_id=other) == [second]
    assert listed(api, client_id=str(uuid.uuid4())) == []
    assert listed(api, due_from="2026-01-01", due_to="2026-01-31") == [first, second]
    assert listed(api, due_from="2026-01-02") == [second]
    assert listed(api, due_to="2026-01-30") == [first]
    assert listed(api, overdue=True, include_void=True) == [first, second]
    assert listed(api, overdue=True, client_id=other) == [second]


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"offset": -1}, "offset"),
        ({"payment_status": "late"}, "payment_status"),
        ({"overdue": "maybe"}, "overdue"),
        ({"client_id": "x"}, "client_id"),
        ({"due_from": "tomorrow"}, "due_from"),
        ({"due_from": "2026-01-02", "due_to": "2026-01-01"}, "due_to"),
    ],
)
def test_invalid_list_parameters(api: TestClient, params: dict, field: str) -> None:
    response = api.get("/charges", params=params)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]


def test_default_page_size(api: TestClient, create: Callable, db: Session) -> None:
    created = create()
    account_id = uuid.UUID(api.get("/me").json()["account"]["id"])
    db.add_all(
        Charge(
            account_id=account_id,
            client_id=uuid.UUID(created["client_id"]),
            description="Demo",
            amount_agorot=1,
            created_at=LONG_AGO,
            updated_at=LONG_AGO,
        )
        for _ in range(100)
    )
    db.commit()

    assert len(listed(api)) == 50
    assert len(listed(api, limit=100)) == 100
