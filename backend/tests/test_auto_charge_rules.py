"""The decision itself, without a database."""

import uuid
from dataclasses import replace
from datetime import date

import pytest

from app.auto_charges import Action, Booking, Terms, decide

LESSON = Terms(
    scheduled=True,
    due_date=date(2026, 3, 10),
    service_id=uuid.uuid4(),
    description="Demo lesson",
    amount_agorot=15_000,
)
OTHER = replace(
    LESSON, service_id=uuid.uuid4(), description="Demo workshop", amount_agorot=20_000
)
FREE = replace(LESSON, amount_agorot=0)
NO_SERVICE = Terms(scheduled=True, due_date=LESSON.due_date)
CANCELLED = replace(LESSON, scheduled=False)
NEXT_DAY = replace(LESSON, due_date=date(2026, 3, 11))
LEAVE, VOID = (Action.LEAVE, {}), (Action.VOID, {})

EXPECTED = Booking(LESSON, "expected")
ABSENT = Booking(LESSON, "absent")
NOT_ATTENDING = Booking(LESSON, None)


@pytest.mark.parametrize(
    ("terms", "attendance", "owes"),
    [
        (LESSON, "expected", True),
        (LESSON, "present", True),
        (LESSON, "absent", False),
        (LESSON, None, False),
        (replace(LESSON, amount_agorot=1), "expected", True),
        (FREE, "expected", False),
        (NO_SERVICE, "expected", False),
        (CANCELLED, "present", False),
    ],
)
def test_who_owes(terms: Terms, attendance: str | None, owes: bool) -> None:
    assert Booking(terms, attendance).owes is owes


STARTS_TO_OWE = [
    (NOT_ATTENDING, EXPECTED),
    (ABSENT, EXPECTED),
    (ABSENT, Booking(LESSON, "present")),
    (Booking(CANCELLED, "expected"), EXPECTED),
    (Booking(NO_SERVICE, "expected"), EXPECTED),
    (Booking(FREE, "expected"), EXPECTED),
]
STOPS_OWING = [(before, after) for after, before in STARTS_TO_OWE]
STILL_OWES = [
    (EXPECTED, EXPECTED),
    (EXPECTED, Booking(LESSON, "present")),
    (EXPECTED, Booking(NEXT_DAY, "expected")),
    (EXPECTED, Booking(OTHER, "expected")),
]
NEVER_OWES = [(ABSENT, ABSENT), (ABSENT, Booking(OTHER, "absent"))]


@pytest.mark.parametrize(("before", "after"), STARTS_TO_OWE)
def test_a_charge_is_created_for_who_starts_to_owe(before: Booking, after: Booking) -> None:
    assert decide(before, after, has_charge=False) == (
        Action.CREATE,
        {
            "service_id": LESSON.service_id,
            "description": "Demo lesson",
            "amount_agorot": 15_000,
            "due_date": date(2026, 3, 10),
        },
    )
    assert decide(before, after, has_charge=False, archived=True) == LEAVE
    # Kept while the client was absent, for example because it had a payment.
    assert decide(before, after, has_charge=True)[0] is not Action.CREATE


@pytest.mark.parametrize(("before", "after"), [*STOPS_OWING, *STILL_OWES, *NEVER_OWES])
def test_a_missing_charge_is_not_created_otherwise(before: Booking, after: Booking) -> None:
    assert decide(before, after, has_charge=False) == LEAVE


@pytest.mark.parametrize("archived", [False, True])
@pytest.mark.parametrize(("before", "after"), [*STOPS_OWING, *NEVER_OWES])
def test_an_unpaid_charge_that_is_not_owed_is_voided(
    before: Booking, after: Booking, archived: bool
) -> None:
    assert decide(before, after, has_charge=True, archived=archived) == VOID


@pytest.mark.parametrize(
    ("before", "after"), [*STARTS_TO_OWE, *STOPS_OWING, *STILL_OWES, *NEVER_OWES]
)
def test_a_charge_with_a_payment_is_never_changed(before: Booking, after: Booking) -> None:
    assert decide(before, after, has_charge=True, has_payment=True) == LEAVE


@pytest.mark.parametrize(
    ("terms", "changes"),
    [
        (LESSON, {}),
        (replace(LESSON, amount_agorot=18_000, description="Renamed"), {}),
        (NEXT_DAY, {"due_date": NEXT_DAY.due_date}),
        (
            OTHER,
            {
                "service_id": OTHER.service_id,
                "description": "Demo workshop",
                "amount_agorot": 20_000,
            },
        ),
        (replace(OTHER, due_date=NEXT_DAY.due_date), "everything"),
    ],
)
@pytest.mark.parametrize("attendance", ["expected", "present"])
def test_an_unpaid_charge_follows_only_what_changed(
    terms: Terms, changes: dict | str, attendance: str
) -> None:
    after = Booking(terms, attendance)
    if changes == "everything":
        changes = terms.charge_values()

    action, values = decide(EXPECTED, after, has_charge=True)

    assert values == changes
    assert action is (Action.UPDATE if changes else Action.LEAVE)
