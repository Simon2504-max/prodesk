"""Automatic charges through the API: each booking operation and what it does to them."""

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, delete, event, update
from sqlalchemy.orm import Session

from app import auto_charges
from app.models import Charge

LONG_AGO = datetime(2020, 1, 1, tzinfo=UTC)
PERIOD = {"starts_at": "2026-03-10T08:00:00Z", "ends_at": "2026-03-10T09:00:00Z"}
NEXT_DAY = {"starts_at": "2026-03-11T08:00:00Z", "ends_at": "2026-03-11T09:00:00Z"}
PAYMENT = {"amount_agorot": 5_000, "paid_on": "2026-03-10"}


class Studio:
    """Short calls to the API. Every one of them must succeed."""

    def __init__(self, api: TestClient) -> None:
        self.api = api

    def call(self, method: str, url: str, body: dict | None = None) -> dict:
        response = self.api.request(method, url, json=body)
        assert response.status_code in (200, 201, 204), (method, url, response.text)
        return response.json() if response.content else {}

    def client(self, name: str = "Dana Demo") -> str:
        return self.call("POST", "/clients", {"name": name})["id"]

    def service(self, price: int = 15_000, name: str = "Demo lesson") -> str:
        body = {"name": name, "default_price_agorot": price}
        return self.call("POST", "/services", body)["id"]

    def session(self, service_id: str, **values: str) -> str:
        body = PERIOD | {"service_id": service_id} | values
        return self.call("POST", "/appointments", body)["id"]

    def change(self, session: str, **values: object) -> None:
        self.call("PATCH", f"/appointments/{session}", values)

    def cancel(self, session: str) -> None:
        self.call("POST", f"/appointments/{session}/cancel")

    def uncancel(self, session: str) -> None:
        self.call("POST", f"/appointments/{session}/uncancel")

    def delete(self, session: str) -> None:
        self.call("DELETE", f"/appointments/{session}")

    def add(self, session: str, client: str) -> dict:
        return self.call("POST", f"/appointments/{session}/attendees", {"client_id": client})

    def mark(self, session: str, client: str, attendance: str) -> dict:
        url = f"/appointments/{session}/attendees/{client}"
        return self.call("PATCH", url, {"attendance": attendance})

    def charge_ids(self, session: str) -> dict[str, str | None]:
        attendees = self.call("GET", f"/appointments/{session}")["attendees"]
        return {attendee["client_id"]: attendee["charge_id"] for attendee in attendees}

    def remove(self, session: str, client: str) -> None:
        self.call("DELETE", f"/appointments/{session}/attendees/{client}")

    def archive(self, client: str) -> None:
        self.call("POST", f"/clients/{client}/archive")

    def pay(self, charge: dict) -> dict:
        return self.call("POST", f"/charges/{charge['id']}/payments", PAYMENT)

    def void(self, charge: dict) -> None:
        self.call("POST", f"/charges/{charge['id']}/void")

    def charges(self, client: str | None = None, *, void: bool = False) -> list[dict]:
        query = f"include_void={void}" + (f"&client_id={client}" if client else "")
        return self.call("GET", f"/charges?{query}")

    def charge(self, client: str) -> dict:
        (charge,) = self.charges(client)
        return charge


@pytest.fixture
def studio(api: TestClient) -> Studio:
    return Studio(api)


@pytest.fixture
def lesson(studio: Studio) -> str:
    return studio.service()


@pytest.fixture
def session(studio: Studio, lesson: str) -> str:
    return studio.session(lesson)


@pytest.fixture
def dana(studio: Studio, session: str) -> str:
    """A client booked in the session."""
    client = studio.client()
    studio.add(session, client)
    return client


def test_adding_a_client_creates_the_charge(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    expected = {
        "client_id": dana,
        "appointment_id": session,
        "service_id": lesson,
        "description": "Demo lesson",
        "amount_agorot": 15_000,
        "due_date": "2026-03-10",
        "period_start": None,
        "period_end": None,
        "source": "auto",
        "status": "active",
        "payment_status": "unpaid",
    }
    assert studio.charge(dana).items() >= expected.items()


def test_adding_twice_creates_one_charge(studio: Studio, session: str, dana: str) -> None:
    before = studio.charges(void=True)

    studio.add(session, dana)

    assert studio.charges(void=True) == before
    assert len(before) == 1


@pytest.mark.parametrize("back_to", ["expected", "present"])
def test_absent_voids_and_coming_back_creates_again(
    studio: Studio, session: str, dana: str, back_to: str
) -> None:
    first = studio.charge(dana)

    studio.mark(session, dana, "absent")
    assert studio.charges(dana) == []
    (voided,) = studio.charges(dana, void=True)
    assert (voided["id"], voided["status"]) == (first["id"], "void")
    assert voided["voided_at"] is not None

    studio.mark(session, dana, back_to)
    second = studio.charge(dana)
    assert second["id"] != first["id"]
    assert (second["amount_agorot"], second["due_date"]) == (15_000, "2026-03-10")


def test_present_keeps_the_charge(studio: Studio, session: str, dana: str) -> None:
    before = studio.charge(dana)

    for attendance in ("present", "expected", "present"):
        studio.mark(session, dana, attendance)
        assert studio.charges(dana, void=True) == [before]


def test_removing_voids_the_charge_and_adding_again_creates_one(
    studio: Studio, session: str, dana: str
) -> None:
    studio.remove(session, dana)
    assert studio.charges(dana) == []

    studio.add(session, dana)
    assert studio.charge(dana)["status"] == "active"
    assert len(studio.charges(dana, void=True)) == 2


CHANGED_BY = {"delete": {"appointment_deleted": True}}
OPERATIONS = {
    "absent": lambda studio, session, client: studio.mark(session, client, "absent"),
    "remove": lambda studio, session, client: studio.remove(session, client),
    "cancel": lambda studio, session, client: studio.cancel(session),
    "delete": lambda studio, session, client: studio.delete(session),
    "free service": lambda studio, session, client: studio.change(
        session, service_id=studio.service(0)
    ),
    "move": lambda studio, session, client: studio.change(session, **NEXT_DAY),
    "other service": lambda studio, session, client: studio.change(
        session, service_id=studio.service(20_000, "Demo workshop")
    ),
}


@pytest.mark.parametrize("operation", OPERATIONS)
def test_a_charge_with_a_payment_never_changes(
    studio: Studio, session: str, dana: str, operation: str
) -> None:
    studio.pay(studio.charge(dana))
    before = studio.charge(dana)
    assert before["payment_status"] == "partial"

    OPERATIONS[operation](studio, session, dana)

    after = before | CHANGED_BY.get(operation, {})
    assert studio.charges(dana, void=True) == [after]


def test_a_void_payment_does_not_protect_the_charge(
    studio: Studio, session: str, dana: str
) -> None:
    payment = studio.pay(studio.charge(dana))
    studio.call("POST", f"/payments/{payment['id']}/void")

    studio.mark(session, dana, "absent")

    assert studio.charges(dana) == []


def test_a_paid_charge_is_found_again_when_the_client_comes_back(
    studio: Studio, session: str, dana: str
) -> None:
    studio.pay(studio.charge(dana))
    before = studio.charge(dana)

    studio.remove(session, dana)
    studio.add(session, dana)
    studio.mark(session, dana, "absent")
    studio.mark(session, dana, "present")

    assert studio.charges(dana, void=True) == [before]


def test_cancel_and_uncancel(studio: Studio, session: str, dana: str) -> None:
    paid, absent, present = (studio.client(name) for name in ("Paid", "Absent", "Present"))
    for client in (paid, absent, present):
        studio.add(session, client)
    studio.pay(studio.charge(paid))
    studio.mark(session, absent, "absent")
    studio.mark(session, present, "present")
    kept = studio.charge(paid)

    studio.cancel(session)
    assert studio.charges() == [kept]
    studio.cancel(session)
    assert studio.charges() == [kept]

    studio.uncancel(session)
    assert studio.charge(paid) == kept
    assert studio.charges(absent) == []
    for client in (dana, present):
        assert studio.charge(client)["amount_agorot"] == 15_000
    everything = studio.charges(void=True)
    studio.uncancel(session)
    assert studio.charges(void=True) == everything


def test_deleting_voids_only_the_unpaid_automatic_charges(
    studio: Studio, session: str, dana: str
) -> None:
    paid, absent = studio.client("Paid"), studio.client("Absent")
    for client in (paid, absent):
        studio.add(session, client)
    studio.pay(studio.charge(paid))
    studio.mark(session, absent, "absent")
    kept = studio.charge(paid)
    body = {"client_id": dana, "appointment_id": session, "description": "Manual"}
    manual = studio.call("POST", "/charges", body | {"amount_agorot": 1_000})
    # The charge of another session of the same client.
    other = studio.session(studio.service(20_000, "Demo workshop"))
    studio.add(other, dana)

    studio.delete(session)

    left = {charge["id"]: charge for charge in studio.charges()}
    assert left.pop(kept["id"]) == kept | {"appointment_deleted": True}
    assert left.pop(manual["id"]) == manual | {"appointment_deleted": True}
    (unrelated,) = left.values()
    assert unrelated["appointment_id"] == other
    assert unrelated["appointment_deleted"] is False
    rows = studio.call("GET", "/balances")
    assert {row["client_id"]: row["remaining_agorot"] for row in rows} == {
        paid: 10_000,
        dana: 21_000,
    }


def test_a_session_tells_what_was_paid_for_it(
    studio: Studio, session: str, dana: str
) -> None:
    def paid() -> int:
        return studio.call("GET", f"/appointments/{session}")["paid_agorot"]

    assert paid() == 0
    payment = studio.pay(studio.charge(dana))
    noa = studio.client("Noa Demo")
    body = {"client_id": noa, "appointment_id": session, "description": "Manual"}
    studio.pay(studio.call("POST", "/charges", body | {"amount_agorot": 5_000}))
    # Another session does not count.
    other = studio.session(studio.service(20_000, "Demo workshop"))
    studio.add(other, noa)
    (elsewhere,) = [c for c in studio.charges(noa) if c["appointment_id"] == other]
    studio.pay(elsewhere)
    assert paid() == 10_000

    # The charge of a client who was removed is still there.
    studio.remove(session, dana)
    assert paid() == 10_000
    studio.call("POST", f"/payments/{payment['id']}/void")
    assert paid() == 5_000


def test_one_charge_tells_that_its_session_was_deleted(
    studio: Studio, session: str, dana: str
) -> None:
    charge = studio.pay(studio.charge(dana))["charge_id"]
    url = f"/charges/{charge}"
    assert studio.call("GET", url)["appointment_deleted"] is False
    studio.cancel(session)
    assert studio.call("GET", url)["appointment_deleted"] is False

    studio.delete(session)

    assert studio.call("GET", url)["appointment_deleted"] is True


def test_deleting_the_only_session_leaves_nothing_to_pay(
    studio: Studio, session: str, dana: str
) -> None:
    studio.delete(session)

    assert studio.call("GET", "/balances") == []
    (void,) = studio.charges(dana, void=True)
    assert void["status"] == "void"


def test_deleting_a_cancelled_session_voids_a_charge_no_longer_paid(
    studio: Studio, session: str, dana: str
) -> None:
    payment = studio.pay(studio.charge(dana))
    studio.cancel(session)
    studio.call("POST", f"/payments/{payment['id']}/void")
    assert studio.charge(dana)["payment_status"] == "unpaid"

    studio.delete(session)

    assert studio.charges(dana) == []


@pytest.mark.parametrize("close", ["cancel", "delete"])
def test_closing_voids_the_charge_left_by_a_removed_client(
    studio: Studio, session: str, dana: str, close: str
) -> None:
    payment = studio.pay(studio.charge(dana))
    studio.remove(session, dana)
    studio.call("POST", f"/payments/{payment['id']}/void")
    assert studio.charge(dana)["payment_status"] == "unpaid"

    OPERATIONS[close](studio, session, dana)

    assert studio.charges(dana) == []


@pytest.mark.parametrize("legacy", [False, True])
def test_without_a_price_nothing_is_created(
    studio: Studio, legacy_id: str, legacy: bool
) -> None:
    session = legacy_id if legacy else studio.session(studio.service(0))
    client = studio.client()

    studio.add(session, client)
    studio.mark(session, client, "absent")
    studio.mark(session, client, "present")
    studio.cancel(session)
    studio.uncancel(session)

    assert studio.charges(void=True) == []


def test_the_smallest_price_creates_a_charge(studio: Studio) -> None:
    client = studio.client()
    studio.add(studio.session(studio.service(1)), client)

    assert studio.charge(client)["amount_agorot"] == 1


def test_a_new_service_updates_the_unpaid_charge(
    studio: Studio, session: str, dana: str
) -> None:
    before = studio.charge(dana)
    workshop = studio.service(20_000, "Demo workshop")

    studio.change(session, service_id=workshop)

    after = studio.charge(dana)
    assert after == before | {
        "service_id": workshop,
        "description": "Demo workshop",
        "amount_agorot": 20_000,
        "remaining_agorot": 20_000,
        "updated_at": after["updated_at"],
    }
    assert after["updated_at"] > before["updated_at"]


def test_choosing_the_service_of_an_old_session_charges_who_is_not_absent(
    studio: Studio, lesson: str, legacy_id: str
) -> None:
    expected, present, absent, archived = (
        studio.client(name) for name in ("Expected", "Present", "Absent", "Archived")
    )
    for client in (expected, present, absent, archived):
        studio.add(legacy_id, client)
    studio.mark(legacy_id, present, "present")
    studio.mark(legacy_id, absent, "absent")
    studio.archive(archived)
    assert studio.charges(void=True) == []

    studio.change(legacy_id, service_id=lesson)

    charges = studio.charges(void=True)
    assert {charge["client_id"] for charge in charges} == {expected, present}
    assert {(c["amount_agorot"], c["due_date"]) for c in charges} == {(15_000, "2026-03-10")}


def test_without_a_price_any_more_the_charge_is_voided_then_created_again(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    absent = studio.client("Absent")
    studio.add(session, absent)
    studio.mark(session, absent, "absent")

    studio.change(session, service_id=studio.service(0))
    assert studio.charges() == []

    studio.change(session, service_id=lesson)
    assert studio.charge(dana)["amount_agorot"] == 15_000
    assert studio.charges(absent) == []


def test_a_new_date_changes_only_the_due_date(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    before = studio.charge(dana)
    studio.call("PATCH", f"/services/{lesson}", {"default_price_agorot": 18_000})
    assert studio.charge(dana) == before

    studio.change(session, **NEXT_DAY)

    after = studio.charge(dana)
    changed = {"due_date": "2026-03-11", "updated_at": after["updated_at"]}
    assert after == before | changed


def test_what_was_edited_by_hand_survives_a_move(
    studio: Studio, session: str, dana: str
) -> None:
    edited = {"amount_agorot": 9_900, "description": "Discount"}
    url = f"/charges/{studio.charge(dana)['id']}"
    before = studio.call("PATCH", url, edited | {"due_date": "2026-04-01"})

    # The same day: the due date chosen by hand stays too.
    studio.change(session, starts_at="2026-03-10T08:30:00Z")
    assert studio.charge(dana) == before

    studio.change(session, **NEXT_DAY)
    after = studio.charge(dana)
    assert after.items() >= (edited | {"due_date": "2026-03-11"}).items()


def test_other_changes_leave_the_charge_alone(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    before = studio.charge(dana)

    studio.change(session, title="Demo", note="Demo", ends_at="2026-03-10T10:00:00Z")
    studio.change(session, service_id=lesson, starts_at=PERIOD["starts_at"])

    assert studio.charge(dana) == before


def test_a_charge_voided_by_hand_stays_void(
    studio: Studio, session: str, dana: str
) -> None:
    studio.void(studio.charge(dana))
    before = studio.charges(dana, void=True)

    studio.mark(session, dana, "present")
    studio.change(session, **NEXT_DAY)
    studio.change(session, service_id=studio.service(20_000, "Demo workshop"))
    studio.mark(session, dana, "expected")
    studio.add(session, dana)

    assert studio.charges(dana, void=True) == before


def test_an_old_booking_without_a_charge_gets_none(
    studio: Studio, session: str, dana: str, db: Session
) -> None:
    db.execute(delete(Charge))
    db.commit()

    studio.mark(session, dana, "present")
    studio.change(session, **NEXT_DAY)

    assert studio.charges(void=True) == []


def test_an_archived_client_never_gets_a_new_charge(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    studio.archive(dana)
    studio.mark(session, dana, "absent")
    assert studio.charges(dana) == []
    voided = studio.charges(dana, void=True)

    studio.mark(session, dana, "present")
    studio.cancel(session)
    studio.uncancel(session)
    studio.change(session, service_id=studio.service(0))
    studio.change(session, service_id=lesson)

    assert studio.charges(dana, void=True) == voided
    # The others in the same session are still charged.
    other = studio.client("Noa Demo")
    studio.add(session, other)
    studio.cancel(session)
    studio.uncancel(session)
    assert studio.charge(other)["status"] == "active"
    assert studio.charges(dana, void=True) == voided


def test_the_existing_charge_of_an_archived_client_follows_the_session(
    studio: Studio, session: str, dana: str
) -> None:
    studio.archive(dana)

    studio.change(session, **NEXT_DAY)
    assert studio.charge(dana)["due_date"] == "2026-03-11"

    studio.cancel(session)
    assert studio.charges(dana) == []


def test_an_archived_service_still_has_a_price(
    studio: Studio, session: str, lesson: str
) -> None:
    studio.call("POST", f"/services/{lesson}/archive")
    client = studio.client()

    studio.add(session, client)

    assert studio.charge(client)["amount_agorot"] == 15_000


def test_manual_charges_are_never_touched(
    studio: Studio, session: str, lesson: str, dana: str
) -> None:
    body = {"client_id": dana, "appointment_id": session, "service_id": lesson}
    manual = studio.call(
        "POST", "/charges", body | {"description": "Manual", "amount_agorot": 1_000}
    )

    studio.change(session, **NEXT_DAY)
    studio.change(session, service_id=studio.service(20_000, "Demo workshop"))
    studio.mark(session, dana, "absent")
    assert studio.charges(dana) == [manual]
    studio.mark(session, dana, "expected")
    # Billed by hand does not prevent the automatic charge.
    assert len(studio.charges(dana)) == 2
    studio.remove(session, dana)
    studio.cancel(session)
    assert studio.charges(dana) == [manual]


@pytest.mark.parametrize(
    ("starts_at", "due_date"),
    [
        ("2026-03-10T21:59:00Z", "2026-03-10"),
        ("2026-03-10T22:00:00Z", "2026-03-11"),
        # Summer time starts on 27 March at 02:00 and ends on 25 October at 02:00.
        ("2026-03-26T21:59:00Z", "2026-03-26"),
        ("2026-03-26T22:00:00Z", "2026-03-27"),
        ("2026-03-27T20:59:00Z", "2026-03-27"),
        ("2026-03-27T21:00:00Z", "2026-03-28"),
        ("2026-10-24T20:59:00Z", "2026-10-24"),
        ("2026-10-24T21:00:00Z", "2026-10-25"),
        ("2026-10-25T21:59:00Z", "2026-10-25"),
        ("2026-10-25T22:00:00Z", "2026-10-26"),
    ],
)
def test_the_due_date_is_the_date_in_israel(
    studio: Studio, session: str, dana: str, starts_at: str, due_date: str
) -> None:
    start = datetime.fromisoformat(starts_at)
    ends_at = start.replace(minute=59, second=59).isoformat()

    studio.change(session, starts_at=starts_at, ends_at=ends_at)
    assert studio.charge(dana)["due_date"] == due_date

    client = studio.client("Noa Demo")
    lesson = studio.charge(dana)["service_id"]
    studio.add(studio.session(lesson, starts_at=starts_at, ends_at=ends_at), client)
    assert studio.charge(client)["due_date"] == due_date


def test_a_failure_saves_neither_the_booking_nor_the_charge(
    studio: Studio, session: str, dana: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = studio.client("Noa Demo")
    url = f"/appointments/{session}"
    before = studio.call("GET", url), studio.charges(void=True)
    real_sync = auto_charges.sync

    def failing_sync(db: Session, *args: object) -> None:
        real_sync(db, *args)
        db.flush()
        raise RuntimeError("Demo failure")

    monkeypatch.setattr(auto_charges, "sync", failing_sync)
    for method, path, body in (
        ("POST", "/attendees", {"client_id": other}),
        ("PATCH", f"/attendees/{dana}", {"attendance": "absent"}),
        ("DELETE", f"/attendees/{dana}", None),
        ("POST", "/cancel", None),
        ("DELETE", "", None),
        ("PATCH", "", NEXT_DAY),
    ):
        with pytest.raises(RuntimeError, match="Demo failure"):
            studio.api.request(method, url + path, json=body)

    assert (studio.call("GET", url), studio.charges(void=True)) == before


def test_attendees_carry_the_id_of_their_charge(studio: Studio, session: str) -> None:
    dana, noa = studio.client(), studio.client("Noa Demo")
    added = studio.add(session, dana)
    studio.add(session, noa)
    # Neither a manual charge nor the charge of another session is shown.
    other = studio.session(studio.service(20_000, "Demo workshop"))
    studio.add(other, dana)
    body = {"client_id": noa, "appointment_id": session, "description": "Manual"}
    studio.call("POST", "/charges", body | {"amount_agorot": 1_000})
    (first,) = [c for c in studio.charges(dana) if c["appointment_id"] == session]
    (second,) = [c for c in studio.charges(noa) if c["source"] == "auto"]

    assert added["charge_id"] == first["id"]
    assert studio.add(session, dana) == added
    assert studio.charge_ids(session) == {dana: first["id"], noa: second["id"]}
    assert studio.mark(session, dana, "present")["charge_id"] == first["id"]
    assert studio.mark(session, dana, "absent")["charge_id"] is None
    assert studio.charge_ids(session) == {dana: None, noa: second["id"]}
    studio.pay(second)
    assert studio.mark(session, noa, "absent")["charge_id"] == second["id"]


def test_reading_a_session_takes_the_same_queries_for_any_number_of_attendees(
    studio: Studio, session: str, dana: str, connection: Connection
) -> None:
    queries = []

    def count() -> int:
        queries.clear()
        assert None not in studio.charge_ids(session).values()
        return len(queries)

    def record(*args: object) -> None:
        queries.append(args[2])

    event.listen(connection, "before_cursor_execute", record)
    one = count()
    for number in range(4):
        studio.add(session, studio.client(f"Demo {number}"))

    assert count() == one
    # The ids for the whole list, then what was paid.
    assert sum("FROM charges" in query for query in queries) == 2
    event.remove(connection, "before_cursor_execute", record)


def test_updated_at_changes_with_the_charge(
    studio: Studio, session: str, dana: str, db: Session
) -> None:
    db.execute(update(Charge).values(updated_at=LONG_AGO))
    db.commit()

    studio.mark(session, dana, "present")
    assert datetime.fromisoformat(studio.charge(dana)["updated_at"]) == LONG_AGO

    studio.mark(session, dana, "absent")
    (voided,) = studio.charges(dana, void=True)
    assert datetime.fromisoformat(voided["updated_at"]) > LONG_AGO


def test_only_ids_are_logged(studio: Studio, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    session = studio.session(studio.service(12_345, "Private service"))
    client = studio.client("Private Name")

    studio.add(session, client)
    charge_id = studio.charge(client)["id"]
    studio.change(session, **NEXT_DAY)
    studio.mark(session, client, "absent")

    for action in ("Created", "Updated", "Voided"):
        assert f"{action} automatic Charge {uuid.UUID(charge_id)}" in caplog.text
    for private in ("Private", "12345", "12_345"):
        assert private not in caplog.text
