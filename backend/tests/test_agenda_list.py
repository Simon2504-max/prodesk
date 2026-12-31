"""Displayed titles, and the attendees in the list of appointments."""

import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, event
from sqlalchemy.orm import Session

from app.models import Appointment

PERIOD = {"starts_at": "2026-03-10T08:00:00Z", "ends_at": "2026-03-10T09:00:00Z"}
DAY = {"from": "2026-03-10T00:00:00Z", "to": "2026-03-11T00:00:00Z"}


def send(api: TestClient, method: str, url: str, body: dict | None = None, **options) -> dict:
    response = api.request(method, url, json=body, **options)
    assert response.status_code in (200, 201), (method, url, response.text)
    return response.json()


def new_service(api: TestClient, name: str = "Demo lesson", **options) -> str:
    body = {"name": name, "default_price_agorot": 15_000}
    return send(api, "POST", "/services", body, **options)["id"]


def new_session(api: TestClient, service_id: str, title: str | None = None, **options) -> str:
    body = PERIOD | {"service_id": service_id, "title": title}
    return f"/appointments/{send(api, 'POST', '/appointments', body, **options)['id']}"


def book(api: TestClient, session: str, name: str, **options) -> str:
    client_id = send(api, "POST", "/clients", {"name": name}, **options)["id"]
    send(api, "POST", f"{session}/attendees", {"client_id": client_id}, **options)
    return client_id


def listed(api: TestClient, params: dict | None = None, **options) -> list[dict]:
    return send(api, "GET", "/appointments", params=DAY | (params or {}), **options)


@pytest.fixture
def legacy(api: TestClient, db: Session) -> str:
    """The URL of an appointment saved before the service was required."""
    appointment = Appointment(
        account_id=uuid.UUID(api.get("/me").json()["account"]["id"]),
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
        **{name: datetime.fromisoformat(value) for name, value in PERIOD.items()},
    )
    db.add(appointment)
    db.commit()
    return f"/appointments/{appointment.id}"


def shown(record: dict) -> tuple:
    return record["service_name"], record["title"], record["display_title"]


def test_the_displayed_title_is_the_title_or_else_the_service(api: TestClient) -> None:
    service_id = new_service(api)
    titled, untitled = new_session(api, service_id, "Demo title"), new_session(api, service_id)

    assert shown(send(api, "GET", titled)) == ("Demo lesson", "Demo title", "Demo title")
    assert shown(send(api, "GET", untitled)) == ("Demo lesson", None, "Demo lesson")

    send(api, "PATCH", f"/services/{service_id}", {"name": "Renamed"})
    assert shown(send(api, "GET", titled)) == ("Renamed", "Demo title", "Demo title")
    assert shown(send(api, "GET", untitled)) == ("Renamed", None, "Renamed")
    assert {item["display_title"] for item in listed(api)} == {"Demo title", "Renamed"}

    cleared = send(api, "PATCH", titled, {"title": None})
    assert shown(cleared) == ("Renamed", None, "Renamed")


def test_every_answer_has_the_current_displayed_title(api: TestClient) -> None:
    session = new_session(api, new_service(api))
    other = new_service(api, "Demo workshop")

    changed = send(api, "PATCH", session, {"service_id": other})

    assert shown(changed) == ("Demo workshop", None, "Demo workshop")
    for action in ("cancel", "uncancel"):
        assert shown(send(api, "POST", f"{session}/{action}")) == shown(changed)


def test_an_old_appointment_without_a_service_has_no_displayed_title(
    api: TestClient, legacy: str
) -> None:
    assert shown(send(api, "GET", legacy)) == (None, None, None)
    (item,) = listed(api)
    assert shown(item) == (None, None, None)
    assert item["attendees"] == []
    # These lock the row, which an optional join would prevent.
    for action in ("cancel", "uncancel"):
        assert shown(send(api, "POST", f"{legacy}/{action}")) == (None, None, None)


def test_the_list_has_the_attendees_by_name_then_id(api: TestClient) -> None:
    service_id = new_service(api)
    session, empty = new_session(api, service_id), new_session(api, service_id)
    noa = book(api, session, "noa Demo")
    twins = sorted(book(api, session, "Twin Demo") for _ in range(2))
    archived = book(api, session, "Dana Demo")
    send(api, "POST", f"/clients/{archived}/archive")
    send(api, "PATCH", f"{session}/attendees/{noa}", {"attendance": "absent"})

    items = {f"/appointments/{item['id']}": item for item in listed(api)}

    assert items[empty]["attendees"] == []
    assert items[session]["attendees"] == [
        {"client_id": archived, "client_name": "Dana Demo", "attendance": "expected"},
        {"client_id": noa, "client_name": "noa Demo", "attendance": "absent"},
        *(
            {"client_id": twin, "client_name": "Twin Demo", "attendance": "expected"}
            for twin in twins
        ),
    ]


def test_a_cancelled_appointment_is_listed_with_its_attendees(api: TestClient) -> None:
    session = new_session(api, new_service(api))
    book(api, session, "Dana Demo")
    send(api, "POST", f"{session}/cancel")

    assert listed(api) == []
    (item,) = listed(api, {"include_cancelled": True})
    assert [one["client_name"] for one in item["attendees"]] == ["Dana Demo"]


def test_the_list_takes_the_same_queries_for_any_size(
    api: TestClient, connection: Connection
) -> None:
    queries = []

    def record(*args: object) -> None:
        queries.append(args[2])

    def count(appointments: int, attendees: int) -> int:
        queries.clear()
        items = listed(api)
        assert len(items) == appointments
        assert sum(len(item["attendees"]) for item in items) == attendees
        return len(queries)

    book(api, new_session(api, new_service(api)), "Dana Demo")
    event.listen(connection, "before_cursor_execute", record)
    one = count(1, 1)
    for number in range(4):
        # A service each: loading them one by one would show.
        session = new_session(api, new_service(api, f"Demo {number}"))
        for client in range(3):
            book(api, session, f"Demo {client}")

    assert count(5, 13) == one
    event.remove(connection, "before_cursor_execute", record)


def test_names_never_cross_accounts(
    client: TestClient, login: Callable, two_accounts: tuple[dict, dict]
) -> None:
    for name in ("A", "B"):
        options = {"headers": login(f"{name.lower()}@example.com")}
        session = new_session(client, new_service(client, f"Service {name}", **options), **options)
        book(client, session, f"Client {name}", **options)

    for name, other in (("A", "B"), ("B", "A")):
        options = {"headers": login(f"{name.lower()}@example.com")}
        (item,) = listed(client, **options)
        assert shown(item) == (f"Service {name}", None, f"Service {name}")
        assert [one["client_name"] for one in item["attendees"]] == [f"Client {name}"]
        assert f"Service {other}" not in str(item) and f"Client {other}" not in str(item)
