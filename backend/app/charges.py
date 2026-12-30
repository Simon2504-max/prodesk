"""Rules for charges, payments and balances, independent of HTTP.

Every operation is scoped to an account. Whatever depends on the amount already paid
locks the charge first, so that concurrent requests can never exceed its amount.
"""

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import Row, Select, and_, case, func, select
from sqlalchemy.orm import Session

from app import records
from app.models import Appointment, Charge, Client, Payment, Service
from app.records import InvalidValue, RuleConflict

logger = logging.getLogger(__name__)

LOCAL_TIMEZONE = ZoneInfo("Asia/Jerusalem")


def utc_now() -> datetime:
    return datetime.now(UTC)


def local_today() -> date:
    """The date on the professional's calendar, which can be ahead of the UTC date."""
    return utc_now().astimezone(LOCAL_TIMEZONE).date()


class _ComputedColumns:
    """The only definition of paid, remaining, payment status and overdue."""

    def __init__(self, account_id: uuid.UUID) -> None:
        self._account_id = account_id
        self._payments = (
            select(Payment.charge_id, func.sum(Payment.amount_agorot).label("paid"))
            .where(Payment.account_id == account_id, Payment.status == "active")
            .group_by(Payment.charge_id)
            .subquery()
        )
        self.paid = func.coalesce(self._payments.c.paid, 0)
        self.remaining = Charge.amount_agorot - self.paid
        self.payment_status = case(
            (self.paid == 0, "unpaid"), (self.remaining > 0, "partial"), else_="paid"
        )
        # Without a due date the comparison is null, hence the default.
        self.overdue = func.coalesce(
            and_(
                Charge.status == "active",
                self.remaining > 0,
                Charge.due_date < local_today(),
            ),
            False,
        )

    def select(self, *columns: Any) -> Select:
        return (
            select(*columns)
            .select_from(Charge)
            .outerjoin(self._payments, self._payments.c.charge_id == Charge.id)
            .where(Charge.account_id == self._account_id)
        )

    def select_charges(self) -> Select:
        """Rows with every column of the charge, then the computed ones."""
        return self.select(
            *Charge.__table__.columns,
            self.paid.label("paid_agorot"),
            self.remaining.label("remaining_agorot"),
            self.payment_status.label("payment_status"),
            self.overdue.label("overdue"),
        )


def _check_period(start: date | None, end: date | None) -> None:
    if (start is None) != (end is None):
        missing = "period_start" if start is None else "period_end"
        raise InvalidValue(missing, "period_incomplete")
    if start is not None and end < start:
        raise InvalidValue("period_end", "period_reversed")


def _get_for_change(db: Session, account_id: uuid.UUID, charge_id: uuid.UUID) -> Charge:
    charge = records.get(db, Charge, account_id, charge_id, lock=True)
    if charge.status == "void":
        raise RuleConflict(f"Charge {charge_id} is void")
    return charge


def _paid_agorot(db: Session, account_id: uuid.UUID, charge_id: uuid.UUID) -> int:
    """Call it with the charge locked, or the result may already be outdated."""
    computed = _ComputedColumns(account_id)
    return db.scalar(computed.select(computed.paid).where(Charge.id == charge_id))


def create(db: Session, account_id: uuid.UUID, values: dict[str, Any]) -> Row:
    _check_period(values["period_start"], values["period_end"])
    client = records.get(db, Client, account_id, values["client_id"])
    service = None
    if values["service_id"] is not None:
        service = records.get(db, Service, account_id, values["service_id"])
    if values["appointment_id"] is not None:
        records.get(db, Appointment, account_id, values["appointment_id"])
    if client.archived_at is not None:
        raise RuleConflict(f"Client {client.id} is archived")
    if service is not None and service.archived_at is not None:
        raise RuleConflict(f"Service {service.id} is archived")
    charge = records.create(db, Charge, account_id, values)
    return get(db, account_id, charge.id)


def get(db: Session, account_id: uuid.UUID, charge_id: uuid.UUID) -> Row:
    query = _ComputedColumns(account_id).select_charges().where(Charge.id == charge_id)
    row = db.execute(query).one_or_none()
    if row is None:
        raise records.RecordNotFound
    return row


def list_charges(
    db: Session,
    account_id: uuid.UUID,
    *,
    client_id: uuid.UUID | None,
    payment_status: str | None,
    overdue: bool,
    due_from: date | None,
    due_to: date | None,
    include_void: bool,
    limit: int,
    offset: int,
) -> Sequence[Row]:
    """Both ends of the due period are included."""
    if due_from is not None and due_to is not None and due_to < due_from:
        raise InvalidValue("due_to", "period_reversed")
    computed = _ComputedColumns(account_id)
    query = computed.select_charges()
    if client_id is not None:
        query = query.where(Charge.client_id == client_id)
    if payment_status is not None:
        query = query.where(computed.payment_status == payment_status)
    if overdue:
        query = query.where(computed.overdue)
    if due_from is not None:
        query = query.where(Charge.due_date >= due_from)
    if due_to is not None:
        query = query.where(Charge.due_date <= due_to)
    if not include_void:
        query = query.where(Charge.status == "active")
    query = query.order_by(Charge.due_date.asc().nulls_last(), Charge.id)
    return db.execute(query.limit(limit).offset(offset)).all()


def update(
    db: Session, account_id: uuid.UUID, charge_id: uuid.UUID, changes: dict[str, Any]
) -> Row:
    """Apply validated changes. Without any change, the record is left untouched."""
    charge = _get_for_change(db, account_id, charge_id)
    if changes:
        _check_period(
            changes.get("period_start", charge.period_start),
            changes.get("period_end", charge.period_end),
        )
        if "amount_agorot" in changes and changes["amount_agorot"] < _paid_agorot(
            db, account_id, charge_id
        ):
            raise RuleConflict(f"Charge {charge_id} is already paid above the new amount")
        for field, value in changes.items():
            setattr(charge, field, value)
        charge.updated_at = utc_now()
        db.commit()
        logger.info("Updated Charge %s", charge_id)
    return get(db, account_id, charge_id)


def void(db: Session, account_id: uuid.UUID, charge_id: uuid.UUID) -> Row:
    """Repeating the call keeps the first date."""
    charge = records.get(db, Charge, account_id, charge_id, lock=True)
    if charge.status != "void":
        if _paid_agorot(db, account_id, charge_id) > 0:
            raise RuleConflict(f"Charge {charge_id} has active payments")
        now = utc_now()
        charge.status = "void"
        charge.voided_at = now
        charge.updated_at = now
        db.commit()
        logger.info("Voided Charge %s", charge_id)
    return get(db, account_id, charge_id)
