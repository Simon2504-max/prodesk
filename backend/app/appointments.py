"""Appointment rules, independent of HTTP. Every operation is scoped to an account.

Every change locks the appointment first, so that concurrent requests on the same
appointment are applied one after the other.
"""

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import records
from app.models import Appointment, Service

logger = logging.getLogger(__name__)

MAX_DURATION = timedelta(hours=24)
MAX_LIST_PERIOD = timedelta(days=92)


class RuleConflict(Exception):
    """The current state forbids the operation. The message is logged: ids only."""


class InvalidPeriod(Exception):
    def __init__(self, field: str, code: str) -> None:
        super().__init__(field, code)
        self.field = field
        self.code = code


def _check_period(
    start: datetime, end: datetime, *, longest: timedelta, end_field: str
) -> None:
    if end <= start:
        raise InvalidPeriod(end_field, "period_not_positive")
    if end - start > longest:
        raise InvalidPeriod(end_field, "period_too_long")


def _check_service(db: Session, account_id: uuid.UUID, service_id: uuid.UUID) -> None:
    service = records.get(db, Service, account_id, service_id)
    if service.archived_at is not None:
        raise RuleConflict(f"Service {service_id} is archived")


def _get_for_change(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID
) -> Appointment:
    appointment = records.get(db, Appointment, account_id, appointment_id, lock=True)
    if appointment.status == "cancelled":
        raise RuleConflict(f"Appointment {appointment_id} is cancelled")
    return appointment


def create(db: Session, account_id: uuid.UUID, values: dict[str, Any]) -> Appointment:
    _check_period(
        values["starts_at"], values["ends_at"], longest=MAX_DURATION, end_field="ends_at"
    )
    if values["service_id"] is not None:
        _check_service(db, account_id, values["service_id"])
    return records.create(db, Appointment, account_id, values)


def list_overlapping(
    db: Session,
    account_id: uuid.UUID,
    *,
    start: datetime,
    end: datetime,
    include_cancelled: bool,
    limit: int,
    offset: int,
) -> Sequence[Appointment]:
    """An appointment that only touches the period, at either end, is not included."""
    _check_period(start, end, longest=MAX_LIST_PERIOD, end_field="to")
    query = select(Appointment).where(
        Appointment.account_id == account_id,
        Appointment.starts_at < end,
        Appointment.ends_at > start,
    )
    if not include_cancelled:
        query = query.where(Appointment.status != "cancelled")
    query = query.order_by(Appointment.starts_at, Appointment.id)
    return db.scalars(query.limit(limit).offset(offset)).all()


def update(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, changes: dict[str, Any]
) -> Appointment:
    """Apply validated changes. Without any change, the record is left untouched."""
    appointment = _get_for_change(db, account_id, appointment_id)
    if not changes:
        return appointment
    _check_period(
        changes.get("starts_at", appointment.starts_at),
        changes.get("ends_at", appointment.ends_at),
        longest=MAX_DURATION,
        end_field="ends_at",
    )
    service_id = changes.get("service_id")
    # A service archived later stays on the appointments that already use it.
    if service_id is not None and service_id != appointment.service_id:
        _check_service(db, account_id, service_id)
    for field, value in changes.items():
        setattr(appointment, field, value)
    appointment.updated_at = datetime.now(UTC)
    db.commit()
    logger.info("Updated Appointment %s", appointment.id)
    return appointment


def set_cancelled(
    db: Session, account_id: uuid.UUID, appointment_id: uuid.UUID, *, cancelled: bool
) -> Appointment:
    """Cancel or uncancel. Repeating the call keeps the first cancellation date."""
    appointment = records.get(db, Appointment, account_id, appointment_id, lock=True)
    if cancelled != (appointment.status == "cancelled"):
        now = datetime.now(UTC)
        appointment.status = "cancelled" if cancelled else "scheduled"
        appointment.cancelled_at = now if cancelled else None
        appointment.updated_at = now
        db.commit()
        logger.info(
            "%s Appointment %s", "Cancelled" if cancelled else "Uncancelled", appointment.id
        )
    return appointment
