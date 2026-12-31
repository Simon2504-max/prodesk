"""Operations on the business tables. Every one of them is scoped to an account."""

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AccountRecord, ArchivableRecord

logger = logging.getLogger(__name__)


class RecordNotFound(Exception):
    """Missing, deleted, or in another account: callers cannot tell which."""


class RuleConflict(Exception):
    """The current state forbids the operation. The message is logged: ids only."""


class InvalidValue(Exception):
    """A submitted value breaks a rule that the request schema cannot express."""

    def __init__(self, field: str, code: str) -> None:
        super().__init__(field, code)
        self.field = field
        self.code = code


def create[T: AccountRecord](
    db: Session, model: type[T], account_id: uuid.UUID, values: dict[str, Any]
) -> T:
    now = datetime.now(UTC)
    record = model(**values, account_id=account_id, created_at=now, updated_at=now)
    db.add(record)
    db.commit()
    logger.info("Created %s %s", model.__name__, record.id)
    return record


def list_records[T: ArchivableRecord](
    db: Session,
    model: type[T],
    account_id: uuid.UUID,
    *,
    include_archived: bool,
    limit: int,
    offset: int,
) -> Sequence[T]:
    query = select(model).where(model.account_id == account_id)
    if not include_archived:
        query = query.where(model.archived_at.is_(None))
    # The id makes the order total, so pages never overlap when names are equal.
    query = query.order_by(func.lower(model.name), model.id)
    return db.scalars(query.limit(limit).offset(offset)).all()


def get[T: AccountRecord](
    db: Session,
    model: type[T],
    account_id: uuid.UUID,
    record_id: uuid.UUID,
    *,
    lock: bool = False,
) -> T:
    """With lock=True, other transactions wait before changing the same record.

    A record marked as deleted is never found, whatever the caller wants to do with it.
    """
    query = select(model).where(model.id == record_id, model.account_id == account_id)
    if hasattr(model, "deleted_at"):
        query = query.where(model.deleted_at.is_(None))
    if lock:
        query = query.with_for_update()
    record = db.scalar(query)
    if record is None:
        raise RecordNotFound
    return record


def update[T: AccountRecord](
    db: Session,
    model: type[T],
    account_id: uuid.UUID,
    record_id: uuid.UUID,
    changes: dict[str, Any],
) -> T:
    """Apply validated changes. Without any change, the record is left untouched."""
    record = get(db, model, account_id, record_id)
    if changes:
        for field, value in changes.items():
            setattr(record, field, value)
        record.updated_at = datetime.now(UTC)
        db.commit()
        logger.info("Updated %s %s", model.__name__, record.id)
    return record


def set_archived[T: ArchivableRecord](
    db: Session,
    model: type[T],
    account_id: uuid.UUID,
    record_id: uuid.UUID,
    *,
    archived: bool,
) -> T:
    """Archive or unarchive. Repeating the call keeps the first archive date."""
    record = get(db, model, account_id, record_id)
    if archived != (record.archived_at is not None):
        now = datetime.now(UTC)
        record.archived_at = now if archived else None
        record.updated_at = now
        db.commit()
        logger.info(
            "%s %s %s", "Archived" if archived else "Unarchived", model.__name__, record.id
        )
    return record
