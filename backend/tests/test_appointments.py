import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Appointment

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
START, END = "2026-03-10T08:00:00Z", "2026-03-10T09:00:00Z"
DEMO = {"starts_at": START, "ends_at": END}
DAY = {"from": "2026-03-10T00:00:00Z", "to": "2026-03-11T00:00:00Z"}
CONFLICT = {"detail": "Conflict"}


@pytest.fixture
def create(api: TestClient, service: dict) -> Callable[..., dict]:
    def _create(**values: object) -> dict:
        body = DEMO | {"service_id": service["id"]} | values
        response = api.post("/appointments", json=body)
        assert response.status_code == 201, response.text
        return response.json()

    return _create


@pytest.fixture
def service(api: TestClient) -> dict:
    body = {"name": "Demo lesson", "default_price_agorot": 15_000}
    return api.post("/services", json=body).json()


def titles(api: TestClient, **params: object) -> list[str]:
    response = api.get("/appointments", params=DAY | params)
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()]


def age_all(db: Session) -> None:
    db.execute(update(Appointment).values(updated_at=LONG_AGO))
    db.commit()


def is_recent(value: str) -> bool:
    return datetime.fromisoformat(value) > LONG_AGO


def test_create_and_read(api: TestClient, create: Callable, service: dict) -> None:
    values = {"title": "אימון", "note": "Bring a ball", "service_id": service["id"]}

    created = create(**values)

    assert created == DEMO | values | {
        "id": created["id"],
        "service_name": "Demo lesson",
        "display_title": "אימון",
        "status": "scheduled",
        "cancelled_at": None,
        "created_at": created["created_at"],
        "updated_at": created["created_at"],
    }
    response = api.get(f"/appointments/{created['id']}")
    assert response.status_code == 200
    assert response.json().items() >= created.items()


def test_only_the_service_and_the_period_are_required(
    api: TestClient, create: Callable
) -> None:
    created = create()
    assert created["title"] is created["note"] is None

    response = api.post("/appointments", json={})
    assert response.json() == {
        "detail": [
            {"field": "service_id", "code": "missing"},
            {"field": "starts_at", "code": "missing"},
            {"field": "ends_at", "code": "missing"},
        ]
    }


def test_times_are_converted_to_utc(api: TestClient, create: Callable) -> None:
    # Israel is at +02:00 in winter and +03:00 in summer.
    created = create(
        starts_at="2026-03-10T10:00:00+02:00", ends_at="2026-03-10T12:00:00+03:00"
    )

    assert (created["starts_at"], created["ends_at"]) == (START, END)
    read = api.get(f"/appointments/{created['id']}").json()
    assert (read["starts_at"], read["ends_at"]) == (START, END)


def test_update_changes_only_the_fields_sent(
    api: TestClient, create: Callable, service: dict, db: Session
) -> None:
    created = create(title="Demo", note="Demo note", service_id=service["id"])
    workshop = {"name": "Demo workshop", "default_price_agorot": 20_000}
    other = api.post("/services", json=workshop).json()["id"]
    url = f"/appointments/{created['id']}"
    age_all(db)

    changes = {"title": "Changed", "note": None, "service_id": other}
    response = api.patch(url, json=changes)

    assert response.status_code == 200
    updated = response.json()
    assert updated == created | {
        "title": "Changed",
        "display_title": "Changed",
        "note": None,
        "service_id": other,
        "service_name": "Demo workshop",
        "updated_at": updated["updated_at"],
    }
    assert is_recent(updated["updated_at"])
    assert api.patch(url, json={}).json() == updated
    assert api.get(url).json().items() >= updated.items()


def test_one_time_is_checked_against_the_stored_one(
    api: TestClient, create: Callable
) -> None:
    created = create()
    url = f"/appointments/{created['id']}"

    for changes in (
        {"starts_at": END},
        {"ends_at": START},
        {"starts_at": "2026-03-09T08:59:59Z"},
        {"ends_at": "2026-03-11T08:00:01Z"},
    ):
        response = api.patch(url, json=changes)
        assert response.status_code == 422
        assert [error["field"] for error in response.json()["detail"]] == ["ends_at"]
    assert api.get(url).json().items() >= created.items()

    moved = {"starts_at": "2026-04-01T08:00:00Z", "ends_at": "2026-04-01T09:00:00Z"}
    assert api.patch(url, json=moved).json().items() >= moved.items()
    later = {"ends_at": "2026-04-01T10:00:00Z"}
    assert api.patch(url, json=later).json().items() >= (moved | later).items()


def test_cancel_and_uncancel(api: TestClient, create: Callable, db: Session) -> None:
    created = create(title="Demo")
    url = f"/appointments/{created['id']}"
    assert api.post(f"{url}/uncancel").json() == created
    age_all(db)

    cancelled = api.post(f"{url}/cancel")
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["cancelled_at"] == cancelled.json()["updated_at"]
    assert is_recent(cancelled.json()["updated_at"])
    # Cancelling again keeps the first date, and the appointment can still be read.
    repeated = api.post(f"{url}/cancel")
    assert repeated.status_code == 200
    assert repeated.json() == cancelled.json()
    assert api.get(url).json().items() >= cancelled.json().items()

    age_all(db)
    restored = api.post(f"{url}/uncancel")
    assert restored.status_code == 200
    assert is_recent(restored.json()["updated_at"])
    assert restored.json() == created | {"updated_at": restored.json()["updated_at"]}


def test_cancelled_appointment_cannot_be_edited(api: TestClient, create: Callable) -> None:
    url = f"/appointments/{create(title='Demo')['id']}"
    cancelled = api.post(f"{url}/cancel").json()

    for changes in ({"title": "Changed"}, {}):
        response = api.patch(url, json=changes)
        assert response.status_code == 409
        assert response.json() == CONFLICT
    assert api.get(url).json().items() >= cancelled.items()

    api.post(f"{url}/uncancel")
    assert api.patch(url, json={"title": "Changed"}).status_code == 200


@pytest.mark.parametrize("cancelled", [False, True])
def test_a_deleted_appointment_is_never_found_again(
    api: TestClient, create: Callable, cancelled: bool
) -> None:
    url = f"/appointments/{create(title='Deleted')['id']}"
    create(title="Kept")
    client_id = api.post("/clients", json={"name": "Dana Demo"}).json()["id"]
    attendees, attendee = f"{url}/attendees", f"{url}/attendees/{client_id}"
    api.post(attendees, json={"client_id": client_id})
    if cancelled:
        api.post(f"{url}/cancel")

    response = api.delete(url)

    assert (response.status_code, response.content) == (204, b"")
    for method, path, body in (
        ("DELETE", url, None),
        ("GET", url, None),
        ("PATCH", url, {"title": "Changed"}),
        ("PATCH", url, {}),
        ("POST", f"{url}/cancel", None),
        ("POST", f"{url}/uncancel", None),
        ("POST", attendees, {"client_id": client_id}),
        ("PATCH", attendee, {"attendance": "present"}),
        ("DELETE", attendee, None),
    ):
        refused = api.request(method, path, json=body)
        assert refused.status_code == 404, (method, path)
        assert refused.json() == {"detail": "Not found"}
    assert titles(api) == titles(api, include_cancelled=True) == ["Kept"]


def test_deleting_erases_nothing(
    api: TestClient, create: Callable, db: Session, count_rows: Callable
) -> None:
    created = create(title="Demo", note="Demo note")
    client_id = api.post("/clients", json={"name": "Dana Demo"}).json()["id"]
    url = f"/appointments/{created['id']}"
    api.post(f"{url}/attendees", json={"client_id": client_id})
    age_all(db)

    api.delete(url)

    tables = ("appointments", "appointment_attendees", "charges")
    assert [count_rows(table) for table in tables] == [1, 1, 1]
    kept = db.scalars(select(Appointment)).one()
    assert (kept.title, kept.note, kept.status) == ("Demo", "Demo note", "cancelled")
    assert kept.deleted_at == kept.cancelled_at == kept.updated_at > LONG_AGO


def test_deleting_keeps_the_first_cancellation_date(
    api: TestClient, create: Callable, db: Session
) -> None:
    url = f"/appointments/{create()['id']}"
    cancelled_at = api.post(f"{url}/cancel").json()["cancelled_at"]

    api.delete(url)

    kept = db.scalars(select(Appointment)).one()
    assert kept.cancelled_at == datetime.fromisoformat(cancelled_at) < kept.deleted_at


def test_archived_service_is_refused_but_stays_where_it_is_used(
    api: TestClient, create: Callable, service: dict
) -> None:
    using = f"/appointments/{create(service_id=service['id'])['id']}"
    workshop = {"name": "Demo workshop", "default_price_agorot": 20_000}
    free = api.post("/services", json=workshop).json()["id"]
    other = f"/appointments/{create(service_id=free)['id']}"
    api.post(f"/services/{service['id']}/archive")
    body = {"service_id": service["id"]}

    for response in (
        api.post("/appointments", json=DEMO | body),
        api.patch(other, json=body),
    ):
        assert response.status_code == 409
        assert response.json() == CONFLICT

    kept = api.patch(using, json=body | {"title": "Changed"})
    assert kept.status_code == 200
    assert kept.json()["service_id"] == service["id"]
    assert len(titles(api)) == 2


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("title", "   "),
        ("title", "x" * 101),
        ("title", "bad\x00title"),
        ("note", ""),
        ("note", "x" * 501),
        ("note", "bad\x00note"),
        ("service_id", None),
        ("service_id", "not-a-uuid"),
        ("starts_at", None),
        ("starts_at", "2026-03-10T08:30:00"),
        ("starts_at", "2026-03-10"),
        ("starts_at", "tomorrow"),
        ("starts_at", 1773129600),
        ("starts_at", "1773129600"),
        ("starts_at", "0001-01-01T00:00:00+14:00"),
        ("ends_at", None),
        ("ends_at", "2026-03-10T08:30:00"),
        ("ends_at", "9999-12-31T23:59:59-12:00"),
        ("ends_at", START),
        ("ends_at", "2026-03-10T07:59:59Z"),
        ("ends_at", "2026-03-11T08:00:01Z"),
        ("status", "cancelled"),
        ("cancelled_at", START),
        ("account_id", "00000000-0000-0000-0000-000000000000"),
        ("price", 4242),
    ],
)
def test_invalid_values_are_refused_without_echo(
    api: TestClient, create: Callable, service: dict, field: str, value: object
) -> None:
    created = create()
    valid = DEMO | {"service_id": service["id"]}
    url = f"/appointments/{created['id']}"

    for response in (
        api.post("/appointments", json=valid | {field: value}),
        api.patch(url, json={field: value}),
    ):
        assert response.status_code == 422
        (error,) = response.json()["detail"]
        assert set(error) == {"field", "code"}
        assert error["field"] == field
        if value is not None and str(value).strip():
            assert str(value) not in response.text

    assert api.get(url).json().items() >= created.items()
    assert len(titles(api)) == 1


def test_an_old_appointment_can_only_be_edited_by_choosing_a_service(
    api: TestClient, service: dict, legacy_id: str
) -> None:
    url = f"/appointments/{legacy_id}"
    before = api.get(url).json()
    assert before["service_id"] is None

    for changes in ({"title": "Changed"}, {"note": "Changed", "service_id": None}):
        refused = api.patch(url, json=changes)
        assert refused.status_code == 422
        assert [error["field"] for error in refused.json()["detail"]] == ["service_id"]
    assert api.patch(url, json={}).status_code == 200
    assert api.get(url).json() == before

    changes = {"note": "Changed", "service_id": service["id"]}
    assert api.patch(url, json=changes).json().items() >= changes.items()
    # From then on, it is an appointment like any other.
    assert api.patch(url, json={"title": "Changed"}).status_code == 200


def test_longest_values_are_accepted(create: Callable) -> None:
    create(title="ש" * 100, note="ש" * 500, ends_at="2026-03-11T08:00:00Z")


def test_unknown_and_malformed_ids(api: TestClient) -> None:
    unknown = api.get(f"/appointments/{uuid.uuid4()}")
    assert unknown.status_code == 404
    assert unknown.json() == {"detail": "Not found"}
    assert api.get("/appointments/not-a-uuid").status_code == 422


@pytest.mark.parametrize(
    ("start", "end", "listed"),
    [
        ("2026-03-10T07:00:00Z", "2026-03-10T08:00:00Z", False),
        ("2026-03-10T07:00:00Z", "2026-03-10T08:00:01Z", True),
        ("2026-03-10T08:15:00Z", "2026-03-10T08:45:00Z", True),
        ("2026-03-10T07:00:00Z", "2026-03-10T10:00:00Z", True),
        (START, END, True),
        ("2026-03-10T08:59:59Z", "2026-03-10T10:00:00Z", True),
        ("2026-03-10T09:00:00Z", "2026-03-10T10:00:00Z", False),
        ("2026-03-10T10:59:59+02:00", "2026-03-10T12:00:00+02:00", True),
    ],
)
def test_list_returns_the_appointments_that_overlap_the_period(
    api: TestClient, create: Callable, start: str, end: str, listed: bool
) -> None:
    create(title="Demo")

    assert titles(api, **{"from": start, "to": end}) == (["Demo"] if listed else [])


def test_list_is_sorted_and_paginated(api: TestClient, create: Callable) -> None:
    for hour in (12, 10, 11):
        create(
            title=str(hour),
            starts_at=f"2026-03-10T{hour}:00:00Z",
            ends_at="2026-03-10T13:00:00Z",
        )

    assert titles(api) == ["10", "11", "12"]
    assert titles(api, limit=2) == ["10", "11"]
    assert titles(api, limit=2, offset=2) == ["12"]


def test_equal_start_times_are_sorted_by_id(api: TestClient, create: Callable) -> None:
    ids = sorted(create()["id"] for _ in range(5))

    pages = [
        api.get("/appointments", params=DAY | {"limit": 1, "offset": offset}).json()
        for offset in range(5)
    ]

    assert [page[0]["id"] for page in pages] == ids


def test_cancelled_appointments_are_listed_on_request(
    api: TestClient, create: Callable
) -> None:
    api.post(f"/appointments/{create(title='Cancelled')['id']}/cancel")
    create(title="Scheduled", starts_at="2026-03-10T08:30:00Z")

    assert titles(api) == ["Scheduled"]
    assert titles(api, include_cancelled=True) == ["Cancelled", "Scheduled"]


def test_default_and_maximum_page_size(api: TestClient, db: Session) -> None:
    account_id = uuid.UUID(api.get("/me").json()["account"]["id"])
    period = {name: datetime.fromisoformat(value) for name, value in DEMO.items()}
    db.add_all(
        Appointment(
            account_id=account_id, created_at=LONG_AGO, updated_at=LONG_AGO, **period
        )
        for _ in range(101)
    )
    db.commit()

    assert len(titles(api)) == 50
    assert len(titles(api, limit=100)) == 100


def test_longest_list_period_is_accepted(api: TestClient) -> None:
    # 92 days: January (31), February (28), March (31), then 2 days.
    params = {"from": "2026-01-01T00:00:00Z", "to": "2026-04-03T00:00:00Z"}
    assert api.get("/appointments", params=params).status_code == 200


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"from": None}, "from"),
        ({"to": None}, "to"),
        ({"from": "2026-03-10T00:00:00"}, "from"),
        ({"to": "2026-03-11"}, "to"),
        ({"to": "1773187200"}, "to"),
        ({"to": DAY["from"]}, "to"),
        ({"to": "2026-03-09T00:00:00Z"}, "to"),
        ({"to": "2026-06-10T00:00:01Z"}, "to"),
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"offset": -1}, "offset"),
        ({"offset": 10**30}, "offset"),
        ({"include_cancelled": "maybe"}, "include_cancelled"),
    ],
)
def test_invalid_list_parameters_are_refused(
    api: TestClient, changes: dict, field: str
) -> None:
    params = {name: value for name, value in (DAY | changes).items() if value is not None}

    response = api.get("/appointments", params=params)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]


def test_titles_and_notes_are_not_logged(
    api: TestClient, create: Callable, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    secrets = {"title": "Private title", "note": "Private note"}

    created = create(**secrets)
    url = f"/appointments/{created['id']}"
    api.patch(url, json=secrets)
    api.post(f"{url}/cancel")
    api.patch(url, json=secrets)
    api.delete(url)

    assert f"Deleted Appointment {created['id']}" in caplog.text
    assert f"Cancelled Appointment {created['id']}" in caplog.text
    assert f"Appointment {created['id']} is cancelled" in caplog.text
    for value in secrets.values():
        assert value not in caplog.text
