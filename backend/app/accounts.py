"""Registration and authentication rules, independent of HTTP."""

import logging

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import EMAIL_UNIQUE_CONSTRAINT, Account, User
from app.security import hash_password, verify_password

logger = logging.getLogger(__name__)


class EmailAlreadyRegistered(Exception):
    pass


class InvalidCredentials(Exception):
    pass


def register(db: Session, *, account_name: str, email: str, password: str) -> User:
    """Create an account and its first user. The email must already be lowercase."""
    account = Account(name=account_name)
    user = User(account=account, email=email, password_hash=hash_password(password))
    db.add(account)
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if exc.orig.diag.constraint_name != EMAIL_UNIQUE_CONSTRAINT:
            raise
        # "from None": the database error text contains the email.
        raise EmailAlreadyRegistered from None
    logger.info("Registered user %s", user.id)
    return user


def authenticate(db: Session, *, email: str, password: str) -> User:
    # The only lookup that is not scoped to an account: the account is not known yet.
    user = db.scalar(select(User).where(User.email == email))
    password_ok = verify_password(password, user.password_hash if user else None)
    if user is None:
        logger.info("Login failed: unknown email")
        raise InvalidCredentials
    if not password_ok:
        logger.info("Login failed: wrong password for user %s", user.id)
        raise InvalidCredentials
    return user
