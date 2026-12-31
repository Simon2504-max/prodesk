"""Rules for charges, payments and balances, independent of HTTP.

Every operation is scoped to an account. Whatever depends on the amount already paid
locks the charge first, so that concurrent requests can never exceed its amount.
"""

import logging
import uuid
from collections.abc import Collection, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import BigInteger, Row, Select, and_, case, cast, func, select
from sqlalchemy.orm import Session

from app import records
from app.models import Appointment, Charge, Client, Payment, Service
from app.records import InvalidValue, RuleConflict

logger = logging.getLogger(__name__)

LOCAL_TIMEZONE = ZoneInfo("Asia/Jerusalem")


def utc_now() -> datetime:
    return datetime.now(UTC)


def local_date(moment: datetime) -> date:
    """The date on the professional's calendar, which can be ahead of the UTC date."""
    return moment.astimezone(LOCAL_TIMEZONE).date()


def local_today() -> date:
    return local_date(utc_now())


class _ComputedColumns:
    """The only definition of paid, remaining, payment status, overdue and upcoming.

    Also tells whether the appointment of the charge was deleted.
    """

    def __init__(self, account_id: uuid.UUID) -> None:
        self._account_id = account_id
        # Read once, so that a charge is never both overdue and upcoming.
        today = local_today()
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
                Charge.due_date < today,
            ),
            False,
        )
        # Only about the date: without one, the charge is due now.
        self.upcoming = func.coalesce(Charge.due_date > today, False)
        self.appointment_deleted = (
            select(Appointment.id)
            .where(
                Appointment.id == Charge.appointment_id,
                Appointment.account_id == account_id,
                Appointment.deleted_at.is_not(None),
            )
            .correlate(Charge)
            .exists()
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
            self.upcoming.label("upcoming"),
            self.appointment_deleted.label("appointment_deleted"),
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


def paid_charge_ids(
    db: Session, account_id: uuid.UUID, charge_ids: Collection[uuid.UUID]
) -> set[uuid.UUID]:
    """Those with an active payment. Call it with the charges locked, as above."""
    computed = _ComputedColumns(account_id)
    query = computed.select(Charge.id).where(Charge.id.in_(charge_ids), computed.paid > 0)
    return set(db.scalars(query))


def paid_for_appointment(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID
) -> int:
    """What was paid on all its active charges, manual ones and former attendees included."""
    computed = _ComputedColumns(account_id)
    # The database widens sums to numeric, which would come back as Decimal.
    paid = cast(func.coalesce(func.sum(computed.paid), 0), BigInteger)
    return db.scalar(
        computed.select(paid).where(
            Charge.appointment_id == appointment_id, Charge.status == "active"
        )
    )


def mark_void(record: Charge | Payment) -> None:
    """The caller commits. The record must be locked and active."""
    now = utc_now()
    record.status = "void"
    record.voided_at = now
    record.updated_at = now


def _set_void(db: Session, record: Charge | Payment) -> None:
    """Repeating the call keeps the first date. The record must be locked."""
    if record.status == "void":
        return
    mark_void(record)
    db.commit()
    logger.info("Voided %s %s", type(record).__name__, record.id)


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
    charge = records.get(db, Charge, account_id, charge_id, lock=True)
    if _paid_agorot(db, account_id, charge_id) > 0:
        raise RuleConflict(f"Charge {charge_id} has active payments")
    _set_void(db, charge)
    return get(db, account_id, charge_id)


def list_payments(
    db: Session, account_id: uuid.UUID, charge_id: uuid.UUID
) -> Sequence[Payment]:
    """Active and void, newest first."""
    query = (
        select(Payment)
        .where(Payment.account_id == account_id, Payment.charge_id == charge_id)
        .order_by(Payment.paid_on.desc(), Payment.created_at.desc(), Payment.id)
    )
    return db.scalars(query).all()


def add_payment(
    db: Session, account_id: uuid.UUID, charge_id: uuid.UUID, values: dict[str, Any]
) -> Payment:
    # One day of tolerance: somewhere, it is already tomorrow.
    if values["paid_on"] > utc_now().date() + timedelta(days=1):
        raise InvalidValue("paid_on", "date_in_future")
    charge = _get_for_change(db, account_id, charge_id)
    paid = _paid_agorot(db, account_id, charge_id)
    if paid + values["amount_agorot"] > charge.amount_agorot:
        raise RuleConflict(f"Payment above the remaining amount of Charge {charge_id}")
    return records.create(db, Payment, account_id, values | {"charge_id": charge_id})


def void_payment(db: Session, account_id: uuid.UUID, payment_id: uuid.UUID) -> Payment:
    # The charge does not need a lock: this can only lower what is paid.
    payment = records.get(db, Payment, account_id, payment_id, lock=True)
    _set_void(db, payment)
    return payment


def list_balances(
    db: Session, account_id: uuid.UUID, *, only_unpaid: bool, limit: int, offset: int
) -> Sequence[Row]:
    """One row per client with an active charge, archived clients included."""

    def total(amount: Any) -> Any:
        # The database widens sums to numeric, which would come back as Decimal.
        return cast(func.sum(amount), BigInteger)

    computed = _ComputedColumns(account_id)
    remaining = total(computed.remaining)
    overdue = total(case((computed.overdue, computed.remaining), else_=0))
    query = (
        computed.select(
            Client.id.label("client_id"),
            Client.name.label("client_name"),
            total(Charge.amount_agorot).label("total_due_agorot"),
            total(computed.paid).label("total_paid_agorot"),
            remaining.label("remaining_agorot"),
            overdue.label("overdue_agorot"),
            total(case((computed.upcoming, 0), else_=computed.remaining)).label(
                "due_now_agorot"
            ),
            total(case((computed.upcoming, computed.remaining), else_=0)).label(
                "upcoming_agorot"
            ),
            func.count().label("active_charge_count"),
        )
        .join(
            Client,
            and_(Client.id == Charge.client_id, Client.account_id == Charge.account_id),
        )
        .where(Charge.status == "active")
        .group_by(Client.id)
        .order_by(overdue.desc(), func.lower(Client.name), Client.id)
    )
    if only_unpaid:
        query = query.having(remaining > 0)
    return db.execute(query.limit(limit).offset(offset)).all()
