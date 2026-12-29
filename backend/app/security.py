import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_LIFETIME = timedelta(minutes=30)

# The library defaults use argon2id.
_hasher = PasswordHasher()
_UNKNOWN_USER_HASH = _hasher.hash(secrets.token_urlsafe(32))


class InvalidAccessToken(Exception):
    """The token is malformed, expired, incomplete or not signed by us."""


@dataclass(frozen=True)
class AccessTokenClaims:
    user_id: uuid.UUID
    account_id: uuid.UUID


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    """Check a password. Pass None as the hash when the user is unknown.

    The same work is done in both cases, so the response time does not reveal
    whether an email is registered.
    """
    try:
        _hasher.verify(password_hash or _UNKNOWN_USER_HASH, password)
    except VerifyMismatchError:
        return False
    return password_hash is not None


def create_access_token(
    claims: AccessTokenClaims, secret_key: str, *, now: datetime | None = None
) -> str:
    issued_at = now or datetime.now(UTC)
    payload = {
        "sub": str(claims.user_id),
        "account_id": str(claims.account_id),
        "iat": issued_at,
        "exp": issued_at + ACCESS_TOKEN_LIFETIME,
    }
    return jwt.encode(payload, secret_key, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str, secret_key: str) -> AccessTokenClaims:
    try:
        payload = jwt.decode(
            token,
            secret_key,
            # Fixed list: the algorithm named in the token header is never trusted.
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub", "account_id"]},
        )
        return AccessTokenClaims(
            user_id=uuid.UUID(payload["sub"]),
            account_id=uuid.UUID(payload["account_id"]),
        )
    except (jwt.InvalidTokenError, ValueError, TypeError, AttributeError) as exc:
        raise InvalidAccessToken(type(exc).__name__) from exc
