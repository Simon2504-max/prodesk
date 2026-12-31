import uuid
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import charges
from app.models import Charge

PAST, FUTURE = "2020-01-01", "2999-01-01"


@pytest.fixture
def new_client(api: TestClient) -> Callable[..., str]:
    def _new_client(name: str = "Dana Demo") -> str:
        return api.post("/clients", json={"name": name}).json()["id"]

    return _new_client


@pytest.fixture
def add(api: TestClient) -> Callable[..., str]:
    """Add a charge, paid in part or in full, and return its URL."""

    def _add(client_id: str, amount: int, paid: int = 0, due: str | None = None) -> str:
        body = {
            "client_id": client_id,
            "description": "Demo",
            "amount_agorot": amount,
            "due_date": due,
        }
        response = api.post("/charges", json=body)
        assert response.status_code == 201, response.text
        url = f"/charges/{response.json()['id']}"
        if paid:
            pay(api, url, paid)
        return url

    return _add


def pay(api: TestClient, url: str, amount: int) -> str:
    body = {"amount_agorot": amount, "paid_on": "2026-01-10"}
    response = api.post(f"{url}/payments", json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def balances(api: TestClient, **params: object) -> list[dict]:
    response = api.get("/balances", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def names(api: TestClient, **params: object) -> list[str]:
    return [row["client_name"] for row in balances(api, **params)]


def test_totals(api: TestClient, new_client: Callable, add: Callable) -> None:
    client_id = new_client()
    add(client_id, 15_000, paid=7_500, due=PAST)
    several = add(client_id, 10_000, paid=1_000, due=FUTURE)
    pay(api, several, 2_000)
    add(client_id, 5_000, paid=5_000, due=PAST)
    add(client_id, 300)

    assert balances(api) == [
        {
            "client_id": client_id,
            "client_name": "Dana Demo",
            "total_due_agorot": 30_300,
            "total_paid_agorot": 15_500,
            "remaining_agorot": 14_800,
            "overdue_agorot": 7_500,
            "due_now_agorot": 7_800,
            "upcoming_agorot": 7_000,
            "active_charge_count": 4,
        }
    ]


def test_void_records_never_count(
    api: TestClient, new_client: Callable, add: Callable
) -> None:
    client_id, only_void = new_client("Dana"), new_client("Noa")
    kept = add(client_id, 1_000, due=PAST)
    api.post(f"/payments/{pay(api, kept, 400)}/void")
    for owner in (client_id, only_void):
        api.post(f"{add(owner, 9_000, due=PAST)}/void")

    (row,) = balances(api)

    assert row["client_id"] == client_id
    assert (row["total_due_agorot"], row["total_paid_agorot"]) == (1_000, 0)
    assert (row["remaining_agorot"], row["overdue_agorot"]) == (1_000, 1_000)
    assert row["active_charge_count"] == 1


@pytest.mark.parametrize(
    ("due", "overdue", "due_now", "upcoming"),
    [
        ("2026-07-14", 700, 700, 0),
        ("2026-07-15", 0, 700, 0),
        ("2026-07-16", 0, 0, 700),
        (None, 0, 700, 0),
    ],
)
def test_what_remains_is_due_now_or_upcoming(
    api: TestClient,
    new_client: Callable,
    add: Callable,
    monkeypatch: pytest.MonkeyPatch,
    due: str | None,
    overdue: int,
    due_now: int,
    upcoming: int,
) -> None:
    monkeypatch.setattr(charges, "utc_now", lambda: datetime(2026, 7, 15, 12, tzinfo=UTC))
    client_id = new_client()
    part_paid = add(client_id, 1_000, paid=300, due=due)
    api.post(f"/payments/{pay(api, part_paid, 200)}/void")
    api.post(f"{add(client_id, 9_000, due=due)}/void")

    (row,) = balances(api)

    assert (row["due_now_agorot"], row["upcoming_agorot"]) == (due_now, upcoming)
    assert row["overdue_agorot"] == overdue
    assert row["due_now_agorot"] + row["upcoming_agorot"] == row["remaining_agorot"] == 700


def test_a_client_with_only_upcoming_charges_still_owes(
    api: TestClient, new_client: Callable, add: Callable
) -> None:
    add(new_client(), 1_000, due=FUTURE)

    (row,) = balances(api, only_unpaid=True)

    assert (row["due_now_agorot"], row["upcoming_agorot"]) == (0, 1_000)


def test_only_clients_with_a_charge_are_listed(
    api: TestClient, new_client: Callable, add: Callable
) -> None:
    assert balances(api) == []
    new_client("Without charge")
    archived = new_client("Archived")
    add(archived, 1_000)
    api.post(f"/clients/{archived}/archive")

    assert names(api) == ["Archived"]


def test_only_unpaid(api: TestClient, new_client: Callable, add: Callable) -> None:
    add(new_client("Paid"), 1_000, paid=1_000)
    partial = new_client("Partial")
    add(partial, 1_000, paid=1_000)
    add(partial, 1_000, paid=999)

    assert names(api) == ["Paid", "Partial"]
    assert names(api, only_unpaid=False) == ["Paid", "Partial"]
    assert names(api, only_unpaid=True) == ["Partial"]


def test_most_overdue_first_then_by_name(
    api: TestClient, new_client: Callable, add: Callable
) -> None:
    add(new_client("beta"), 9_000)
    add(new_client("Alpha"), 1_000)
    add(new_client("Late"), 200, due=PAST)
    add(new_client("Later"), 5_000, paid=4_700, due=PAST)
    twins = [new_client("Twin") for _ in range(2)]
    for client_id in twins:
        add(client_id, 1_000)
    expected = ["Later", "Late", "Alpha", "beta", "Twin", "Twin"]

    assert names(api) == expected
    assert [row["client_id"] for row in balances(api)][-2:] == sorted(twins)
    pages = [names(api, limit=4, offset=offset) for offset in (0, 4, 8)]
    assert pages == [expected[:4], expected[4:], []]


def test_large_totals_stay_whole_numbers(
    api: TestClient, new_client: Callable, db: Session
) -> None:
    client_id = new_client()
    now = datetime.now(UTC)
    db.add_all(
        Charge(
            account_id=uuid.UUID(api.get("/me").json()["account"]["id"]),
            client_id=uuid.UUID(client_id),
            description="Demo",
            amount_agorot=10_000_000,
            created_at=now,
            updated_at=now,
        )
        for _ in range(300)
    )
    db.commit()

    (row,) = balances(api)

    # Above the largest 32-bit integer.
    assert row["total_due_agorot"] == row["remaining_agorot"] == 3_000_000_000
    assert type(row["total_due_agorot"]) is type(row["due_now_agorot"]) is int
    assert row["due_now_agorot"] == 3_000_000_000


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"offset": -1}, "offset"),
        ({"only_unpaid": "maybe"}, "only_unpaid"),
    ],
)
def test_invalid_parameters(api: TestClient, params: dict, field: str) -> None:
    response = api.get("/balances", params=params)

    assert response.status_code == 422
    assert [error["field"] for error in response.json()["detail"]] == [field]
