"""Automatic charges: what each attendee of an appointment owes for it.

`decide` is the only place with the rules. Every operation on a booking goes through it.
"""

import uuid
from dataclasses import dataclass
from datetime import date
from enum import Enum
from typing import Any


@dataclass(frozen=True)
class Terms:
    """What an appointment asks from each client who owes it."""

    scheduled: bool
    due_date: date
    service_id: uuid.UUID | None = None
    description: str | None = None
    amount_agorot: int = 0

    def charge_values(self) -> dict[str, Any]:
        return {
            "service_id": self.service_id,
            "description": self.description,
            "amount_agorot": self.amount_agorot,
            "due_date": self.due_date,
        }


@dataclass(frozen=True)
class Booking:
    """One client in one appointment. The attendance is None for who does not attend."""

    terms: Terms
    attendance: str | None

    @property
    def owes(self) -> bool:
        return (
            self.terms.scheduled
            and self.terms.amount_agorot > 0
            and self.attendance not in (None, "absent")
        )


class Action(Enum):
    LEAVE = "Left"
    CREATE = "Created"
    UPDATE = "Updated"
    VOID = "Voided"


def decide(
    before: Booking,
    after: Booking,
    *,
    has_charge: bool,
    has_payment: bool = False,
    archived: bool = False,
) -> tuple[Action, dict[str, Any]]:
    """What to do with the active automatic charge, and the values to write in it.

    `before` and `after` surround the operation. Comparing them, rather than looking only
    at the result, keeps what was done by hand: a voided charge or an edited amount.
    """
    if not has_charge:
        if after.owes and not before.owes and not archived:
            return Action.CREATE, after.terms.charge_values()
        return Action.LEAVE, {}
    if has_payment:
        return Action.LEAVE, {}
    if not after.owes:
        return Action.VOID, {}
    changes = after.terms.charge_values()
    if after.terms.service_id == before.terms.service_id:
        # The price may have changed since, or the amount may have been edited by hand.
        changes = {"due_date": after.terms.due_date}
    if after.terms.due_date == before.terms.due_date:
        del changes["due_date"]
    return (Action.UPDATE, changes) if changes else (Action.LEAVE, {})
