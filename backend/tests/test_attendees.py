import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import AppointmentAttendee, Client

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
CONFLICT = {"detail": "Conflict"}
NOT_FOUND = {"detail": "Not found"}


@pytest.fixture
def appointment(api: TestClient) -> str:
    """The URL of a scheduled appointment."""
    service = {"name": "Demo lesson", "default_price_agorot": 0}
    body = {
        "service_id": api.post("/services", json=service).json()["id"],
        "starts_at": "2026-03-10T08:00:00Z",
        "ends_at": "2026-03-10T09:00:00Z",
    }
    return f"/appointments/{api.post('/appointments', json=body).json()['id']}"


@pytest.fixture
def new_client(api: TestClient) -> Callable[..., str]:
    def _new_client(name: str = "Dana Demo") -> str:
        return api.post("/clients", json={"name": name}).json()["id"]

    return _new_client


def add(api: TestClient, appointment: str, client_id: str) -> dict:
    response = api.post(f"{appointment}/attendees", json={"client_id": client_id})
    assert response.status_code == 201, response.text
    return response.json()


def attendees(api: TestClient, appointment: str) -> list[dict]:
    return api.get(appointment).json()["attendees"]


def test_add_and_read(api: TestClient, appointment: str, new_client: Callable) -> None:
    assert attendees(api, appointment) == []
    before = api.get(appointment).json()
    client_id = new_client()

    added = add(api, appointment, client_id)

    assert added == {
        "client_id": client_id,
        "client_name": "Dana Demo",
        "attendance": "expected",
        "charge_id": None,
        "created_at": added["created_at"],
        "updated_at": added["created_at"],
    }
    assert api.get(appointment).json() == before | {"attendees": [added]}


def test_attendees_are_sorted_by_name(
    api: TestClient, appointment: str, new_client: Callable
) -> None:
    for name in ("charlie", "Bravo", "alpha"):
        add(api, appointment, new_client(name))

    names = [attendee["client_name"] for attendee in attendees(api, appointment)]
    assert names == ["alpha", "Bravo", "charlie"]


def test_adding_twice_changes_nothing(
    api: TestClient, appointment: str, new_client: Callable
) -> None:
    client_id = new_client()
    add(api, appointment, client_id)
    url = f"{appointment}/attendees/{client_id}"
    present = api.patch(url, json={"attendance": "present"}).json()

    for archived in (False, True):
        if archived:
            api.post(f"/clients/{client_id}/archive")
        repeated = api.post(f"{appointment}/attendees", json={"client_id": client_id})
        assert repeated.status_code == 200
        assert repeated.json() == present
    assert attendees(api, appointment) == [present]


def test_set_attendance(
    api: TestClient, appointment: str, new_client: Callable, db: Session
) -> None:
    changed, other = new_client(), new_client("Noa Demo")
    added = add(api, appointment, changed)
    untouched = add(api, appointment, other)

    for attendance in ("present", "absent", "expected"):
        db.execute(
            update(AppointmentAttendee)
            .where(AppointmentAttendee.client_id == uuid.UUID(changed))
            .values(updated_at=LONG_AGO)
        )
        db.commit()
        response = api.patch(
            f"{appointment}/attendees/{changed}", json={"attendance": attendance}
        )
        assert response.status_code == 200
        updated = response.json()
        assert updated == added | {
            "attendance": attendance,
            "updated_at": updated["updated_at"],
        }
        assert datetime.fromisoformat(updated["updated_at"]) > LONG_AGO
        assert attendees(api, appointment) == [updated, untouched]


def test_remove(api: TestClient, appointment: str, new_client: Callable) -> None:
    removed, kept = new_client(), new_client("Noa Demo")
    add(api, appointment, removed)
    remaining = add(api, appointment, kept)

    response = api.delete(f"{appointment}/attendees/{removed}")

    assert response.status_code == 204
    assert response.content == b""
    assert attendees(api, appointment) == [remaining]
    assert api.get(f"/clients/{removed}").status_code == 200
    add(api, appointment, removed)


@pytest.mark.parametrize("attendance", ["present", "absent"])
def test_recorded_attendance_cannot_be_removed_unless_reset(
    api: TestClient, appointment: str, new_client: Callable, attendance: str
) -> None:
    client_id = new_client()
    add(api, appointment, client_id)
    url = f"{appointment}/attendees/{client_id}"
    recorded = api.patch(url, json={"attendance": attendance}).json()

    refused = api.delete(url)
    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert attendees(api, appointment) == [recorded]

    api.patch(url, json={"attendance": "expected"})
    assert api.delete(url).status_code == 204
    assert attendees(api, appointment) == []


def test_archived_client_is_refused_but_stays_where_already_added(
    api: TestClient, appointment: str, new_client: Callable
) -> None:
    attending, other = new_client(), new_client("Noa Demo")
    added = add(api, appointment, attending)
    for client_id in (attending, other):
        api.post(f"/clients/{client_id}/archive")

    response = api.post(f"{appointment}/attendees", json={"client_id": other})

    assert response.status_code == 409
    assert response.json() == CONFLICT
    assert attendees(api, appointment) == [added]
    url = f"{appointment}/attendees/{attending}"
    assert api.patch(url, json={"attendance": "present"}).status_code == 200


def test_attendees_of_a_cancelled_appointment_are_locked(
    api: TestClient, appointment: str, new_client: Callable
) -> None:
    attending, other = new_client(), new_client("Noa Demo")
    added = add(api, appointment, attending)
    api.post(f"{appointment}/cancel")
    url = f"{appointment}/attendees"

    for response in (
        api.post(url, json={"client_id": other}),
        api.post(url, json={"client_id": attending}),
        api.patch(f"{url}/{attending}", json={"attendance": "present"}),
        api.delete(f"{url}/{attending}"),
    ):
        assert response.status_code == 409
        assert response.json() == CONFLICT
    assert attendees(api, appointment) == [added]

    api.post(f"{appointment}/uncancel")
    assert attendees(api, appointment) == [added]
    assert api.delete(f"{url}/{attending}").status_code == 204


def test_at_most_200_attendees(
    api: TestClient, appointment: str, new_client: Callable, db: Session
) -> None:
    account_id = uuid.UUID(api.get("/me").json()["account"]["id"])
    stamps = {"created_at": LONG_AGO, "updated_at": LONG_AGO}
    clients = [Client(account_id=account_id, name="Demo", **stamps) for _ in range(199)]
    db.add_all(clients)
    db.flush()
    db.add_all(
        AppointmentAttendee(
            appointment_id=uuid.UUID(appointment.rsplit("/", 1)[1]),
            client_id=client.id,
            account_id=account_id,
            **stamps,
        )
        for client in clients
    )
    db.commit()
    last = new_client()
    add(api, appointment, last)

    refused = api.post(f"{appointment}/attendees", json={"client_id": new_client()})

    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert len(attendees(api, appointment)) == 200
    # Someone already attending is still accepted when the appointment is full.
    repeated = api.post(f"{appointment}/attendees", json={"client_id": last})
    assert repeated.status_code == 200


def test_unknown_records(
    api: TestClient, appointment: str, new_client: Callable
) -> None:
    client_id, unknown = new_client(), uuid.uuid4()
    missing = f"/appointments/{unknown}/attendees"
    present = {"attendance": "present"}

    for response in (
        api.post(f"{appointment}/attendees", json={"client_id": str(unknown)}),
        api.post(missing, json={"client_id": client_id}),
        api.patch(f"{missing}/{client_id}", json=present),
        api.delete(f"{missing}/{client_id}"),
        # The client exists, but does not attend.
        api.patch(f"{appointment}/attendees/{client_id}", json=present),
        api.delete(f"{appointment}/attendees/{client_id}"),
    ):
        assert response.status_code == 404
        assert response.json() == NOT_FOUND


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({}, "attendance"),
        ({"attendance": None}, "attendance"),
        ({"attendance": "late"}, "attendance"),
        ({"attendance": "Present"}, "attendance"),
        ({"attendance": True}, "attendance"),
        ({"attendance": "present", "reason": "private"}, "reason"),
        ({"attendance": "present", "account_id": str(uuid.uuid4())}, "account_id"),
    ],
)
def test_invalid_attendance_is_refused(
    api: TestClient, appointment: str, new_client: Callable, body: dict, field: str
) -> None:
    client_id = new_client()
    added = add(api, appointment, client_id)

    response = api.patch(f"{appointment}/attendees/{client_id}", json=body)

    assert response.status_code == 422
    (error,) = response.json()["detail"]
    assert set(error) == {"field", "code"}
    assert error["field"] == field
    assert attendees(api, appointment) == [added]


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"client_id": None}, "client_id"),
        ({"client_id": "not-a-uuid"}, "client_id"),
        ({"attendance": "present"}, "attendance"),
        ({"account_id": str(uuid.uuid4())}, "account_id"),
    ],
)
def test_invalid_attendee_is_refused(
    api: TestClient, appointment: str, new_client: Callable, changes: dict, field: str
) -> None:
    body = {"client_id": new_client()} | changes

    response = api.post(f"{appointment}/attendees", json=body)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]
    assert attendees(api, appointment) == []


def test_client_names_are_not_logged(
    api: TestClient,
    appointment: str,
    new_client: Callable,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    client_id = new_client("Private Name")
    url = f"{appointment}/attendees/{client_id}"

    add(api, appointment, client_id)
    api.patch(url, json={"attendance": "present"})
    api.delete(url)
    api.patch(url, json={"attendance": "expected"})
    api.delete(url)

    assert f"Added Client {client_id}" in caplog.text
    assert f"Removed Client {client_id}" in caplog.text
    assert "Private Name" not in caplog.text
