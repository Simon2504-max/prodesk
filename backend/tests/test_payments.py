import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app import charges

CONFLICT = {"detail": "Conflict"}
DEMO = {"amount_agorot": 7_500, "paid_on": "2026-01-10"}


@pytest.fixture
def charge(api: TestClient) -> str:
    """The URL of a charge of 15000 agorot."""
    client_id = api.post("/clients", json={"name": "Dana Demo"}).json()["id"]
    body = {"client_id": client_id, "description": "Demo", "amount_agorot": 15_000}
    return f"/charges/{api.post('/charges', json=body).json()['id']}"


@pytest.fixture
def pay(api: TestClient, charge: str) -> Callable[..., dict]:
    def _pay(amount: int = 7_500, **values: object) -> dict:
        body = DEMO | {"amount_agorot": amount} | values
        response = api.post(f"{charge}/payments", json=body)
        assert response.status_code == 201, response.text
        return response.json()

    return _pay


def balance(api: TestClient, charge: str) -> tuple[int, int, str]:
    found = api.get(charge).json()
    return found["paid_agorot"], found["remaining_agorot"], found["payment_status"]


def test_add_and_read(api: TestClient, charge: str, pay: Callable) -> None:
    values = {"method": "ביט", "note": "First half"}

    created = pay(**values)

    assert created == DEMO | values | {
        "id": created["id"],
        "charge_id": charge.rsplit("/", 1)[1],
        "status": "active",
        "voided_at": None,
        "created_at": created["created_at"],
        "updated_at": created["created_at"],
    }
    assert api.get(charge).json()["payments"] == [created]


def test_partial_payments(api: TestClient, charge: str, pay: Callable) -> None:
    assert balance(api, charge) == (0, 15_000, "unpaid")
    pay(7_500)
    assert balance(api, charge) == (7_500, 7_500, "partial")
    pay(7_499)
    assert balance(api, charge) == (14_999, 1, "partial")
    pay(1)
    assert balance(api, charge) == (15_000, 0, "paid")


def test_payment_above_the_remaining_amount_is_refused(
    api: TestClient, charge: str, pay: Callable
) -> None:
    pay(10_000)

    refused = api.post(f"{charge}/payments", json=DEMO | {"amount_agorot": 5_001})

    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert balance(api, charge) == (10_000, 5_000, "partial")
    pay(5_000)
    assert balance(api, charge) == (15_000, 0, "paid")


def test_void_restores_the_remaining_amount(
    api: TestClient, charge: str, pay: Callable
) -> None:
    pay(5_000)
    payment = pay(10_000)
    url = f"/payments/{payment['id']}/void"

    response = api.post(url)

    assert response.status_code == 200
    voided = response.json()
    assert voided["voided_at"] is not None
    assert voided == payment | {
        "status": "void",
        "voided_at": voided["voided_at"],
        "updated_at": voided["voided_at"],
    }
    assert balance(api, charge) == (5_000, 10_000, "partial")
    # Repeating it changes nothing.
    repeated = api.post(url)
    assert repeated.status_code == 200
    assert repeated.json() == voided
    assert balance(api, charge) == (5_000, 10_000, "partial")
    pay(10_000)
    assert balance(api, charge) == (15_000, 0, "paid")


def test_payments_are_listed_newest_first(
    api: TestClient, charge: str, pay: Callable
) -> None:
    middle = pay(1, paid_on="2026-01-02")
    oldest = pay(1, paid_on="2026-01-01")
    newest = pay(1, paid_on="2026-01-03")
    voided = api.post(f"/payments/{middle['id']}/void").json()

    assert api.get(charge).json()["payments"] == [newest, voided, oldest]


def test_amount_cannot_go_below_what_is_paid(
    api: TestClient, charge: str, pay: Callable
) -> None:
    pay(7_500)
    voided = pay(1)
    api.post(f"/payments/{voided['id']}/void")

    refused = api.patch(charge, json={"amount_agorot": 7_499})

    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert balance(api, charge) == (7_500, 7_500, "partial")
    accepted = api.patch(charge, json={"amount_agorot": 7_500})
    assert accepted.status_code == 200
    assert accepted.json()["payment_status"] == "paid"
    assert api.patch(charge, json={"amount_agorot": 8_000}).status_code == 200
    assert balance(api, charge) == (7_500, 500, "partial")


def test_charge_with_active_payments_cannot_be_voided(
    api: TestClient, charge: str, pay: Callable
) -> None:
    payment = pay()

    refused = api.post(f"{charge}/void")

    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert api.get(charge).json()["status"] == "active"
    api.post(f"/payments/{payment['id']}/void")
    assert api.post(f"{charge}/void").status_code == 200


def test_void_charge_cannot_be_paid(api: TestClient, charge: str) -> None:
    api.post(f"{charge}/void")

    refused = api.post(f"{charge}/payments", json=DEMO)

    assert refused.status_code == 409
    assert refused.json() == CONFLICT
    assert api.get(charge).json()["payments"] == []


def test_paid_charge_is_not_overdue(api: TestClient, charge: str, pay: Callable) -> None:
    api.patch(charge, json={"due_date": "2020-01-01"})

    pay(14_999)
    assert api.get(charge).json()["overdue"] is True
    last = pay(1)
    assert api.get(charge).json()["overdue"] is False
    assert api.get("/charges", params={"overdue": True}).json() == []
    api.post(f"/payments/{last['id']}/void")
    assert api.get(charge).json()["overdue"] is True


def test_list_by_payment_status(api: TestClient, charge: str, pay: Callable) -> None:
    def found(status: str) -> list[int]:
        response = api.get("/charges", params={"payment_status": status})
        return [item["paid_agorot"] for item in response.json()]

    for paid, current in ((0, "unpaid"), (7_500, "partial"), (15_000, "paid")):
        if paid:
            pay(7_500)
        for status in ("unpaid", "partial", "paid"):
            assert found(status) == ([paid] if status == current else [])


def test_archived_client_can_still_pay(
    api: TestClient, charge: str, pay: Callable
) -> None:
    api.post(f"/clients/{api.get(charge).json()['client_id']}/archive")

    pay(15_000)

    assert balance(api, charge) == (15_000, 0, "paid")


def test_paid_on_is_at_most_tomorrow_in_utc(
    api: TestClient, charge: str, pay: Callable, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = datetime(2026, 3, 10, 23, 59, tzinfo=UTC)
    monkeypatch.setattr(charges, "utc_now", lambda: now)
    pay(1, paid_on="2026-03-11")

    refused = api.post(f"{charge}/payments", json=DEMO | {"paid_on": "2026-03-12"})

    assert refused.status_code == 422
    assert refused.json() == {"detail": [{"field": "paid_on", "code": "date_in_future"}]}
    assert balance(api, charge)[0] == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        *(
            ("amount_agorot", v)
            for v in (0, -1, 10_000_001, 10**30, 150.0, 1.5, "150", True, None)
        ),
        *(("paid_on", v) for v in ("2026-02-30", "2026-01-10T00:00:00", "", 0, None)),
        *(("method", v) for v in ("", " ", "x" * 31, "a\x00b", 5)),
        *(("note", v) for v in ("", " ", "x" * 201, "a\x00b", 5)),
        *((field, "private value") for field in ("account_id", "charge_id", "status")),
    ],
)
def test_invalid_payments_are_refused(
    api: TestClient, charge: str, field: str, value: object
) -> None:
    response = api.post(f"{charge}/payments", json=DEMO | {field: value})

    assert response.status_code == 422
    (error,) = response.json()["detail"]
    # Only the field and a code: the submitted value is never repeated.
    assert error.keys() == {"field", "code"}
    assert error["field"] == field
    assert api.get(charge).json()["payments"] == []


def test_required_fields_and_text_limits(
    api: TestClient, charge: str, pay: Callable
) -> None:
    response = api.post(f"{charge}/payments", json={})
    assert response.json() == {
        "detail": [
            {"field": "amount_agorot", "code": "missing"},
            {"field": "paid_on", "code": "missing"},
        ]
    }
    created = pay(method="x" * 30, note="x" * 200)
    assert (len(created["method"]), len(created["note"])) == (30, 200)


def test_unknown_records(api: TestClient) -> None:
    for response in (
        api.post(f"/charges/{uuid.uuid4()}/payments", json=DEMO),
        api.post(f"/payments/{uuid.uuid4()}/void"),
    ):
        assert response.status_code == 404
        assert response.json() == {"detail": "Not found"}


def test_private_text_is_not_logged(
    api: TestClient, charge: str, pay: Callable, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    client_id = api.post("/clients", json={"name": "Private name"}).json()["id"]
    body = {
        "client_id": client_id,
        "description": "Private description",
        "amount_agorot": 100,
    }
    created = api.post("/charges", json=body).json()
    api.patch(charge, json={"description": "Private change"})
    payment = pay(15_000, note="Private note", method="Private method")
    api.post(f"{charge}/payments", json=DEMO | {"note": "Private refusal"})
    api.post(f"{charge}/void")
    api.post(f"/payments/{payment['id']}/void")
    api.post(f"/charges/{created['id']}/void")

    for logged in (
        f"Created Charge {created['id']}",
        f"Created Payment {payment['id']}",
        f"Voided Payment {payment['id']}",
        f"Voided Charge {created['id']}",
        "Refused: Payment above",
        "has active payments",
    ):
        assert logged in caplog.text
    assert "Private" not in caplog.text
