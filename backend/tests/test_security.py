import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app import security
from app.security import (
    AccessTokenClaims,
    InvalidAccessToken,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)

KEY = secrets.token_urlsafe(32)
CLAIMS = AccessTokenClaims(user_id=uuid.uuid4(), account_id=uuid.uuid4())


def payload(**changes: object) -> dict:
    values = {
        "sub": str(CLAIMS.user_id),
        "account_id": str(CLAIMS.account_id),
        "exp": datetime.now(UTC) + timedelta(minutes=5),
    }
    return {k: v for k, v in (values | changes).items() if v is not None}


def test_password_hash_is_argon2id_and_verifies() -> None:
    password_hash = hash_password("demo-password-123")

    assert password_hash.startswith("$argon2id$")
    assert verify_password("demo-password-123", password_hash)
    assert not verify_password("another-password", password_hash)


def test_unknown_user_costs_one_hash_check_and_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real_hasher = security._hasher
    checked = []

    class SpyHasher:
        def verify(self, password_hash: str, password: str) -> bool:
            checked.append(password_hash)
            return real_hasher.verify(password_hash, password)

    monkeypatch.setattr(security, "_hasher", SpyHasher())

    assert not verify_password("demo-password-123", None)
    assert len(checked) == 1


def test_token_round_trip() -> None:
    assert decode_access_token(create_access_token(CLAIMS, KEY), KEY) == CLAIMS


def test_token_expires_after_30_minutes() -> None:
    decoded = jwt.decode(create_access_token(CLAIMS, KEY), KEY, algorithms=["HS256"])

    assert decoded["exp"] - decoded["iat"] == 30 * 60


def test_hand_made_valid_token_is_accepted() -> None:
    # Proves that the refusals below come from the single thing each test changes.
    assert decode_access_token(jwt.encode(payload(), KEY, algorithm="HS256"), KEY) == CLAIMS


def test_unsigned_token_is_refused() -> None:
    token = jwt.encode(payload(), None, algorithm="none")

    with pytest.raises(InvalidAccessToken):
        decode_access_token(token, KEY)


def test_token_signed_with_another_key_is_refused() -> None:
    token = jwt.encode(payload(), secrets.token_urlsafe(32), algorithm="HS256")

    with pytest.raises(InvalidAccessToken):
        decode_access_token(token, KEY)


def test_token_with_another_algorithm_is_refused() -> None:
    token = jwt.encode(payload(), KEY * 2, algorithm="HS512")

    with pytest.raises(InvalidAccessToken):
        decode_access_token(token, KEY * 2)


@pytest.mark.parametrize("claim", ["exp", "sub", "account_id"])
def test_token_without_a_required_claim_is_refused(claim: str) -> None:
    token = jwt.encode(payload(**{claim: None}), KEY, algorithm="HS256")

    with pytest.raises(InvalidAccessToken):
        decode_access_token(token, KEY)


@pytest.mark.parametrize("changes", [{"sub": "not-a-uuid"}, {"account_id": 42}])
def test_token_with_malformed_ids_is_refused(changes: dict) -> None:
    token = jwt.encode(payload(**changes), KEY, algorithm="HS256")

    with pytest.raises(InvalidAccessToken):
        decode_access_token(token, KEY)
