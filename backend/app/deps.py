import logging
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_session
from app.models import Account, User
from app.security import InvalidAccessToken, decode_access_token

logger = logging.getLogger(__name__)

# auto_error=False: this module produces the same 401 for every failure.
_bearer = HTTPBearer(auto_error=False)

SessionDep = Annotated[Session, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def _not_authenticated() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    db: SessionDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if credentials is None:
        raise _not_authenticated()
    try:
        claims = decode_access_token(
            credentials.credentials, settings.secret_key.get_secret_value()
        )
    except InvalidAccessToken as exc:
        logger.info("Access token refused: %s", exc)
        raise _not_authenticated() from None

    # Both ids must match, so a token can never pair a user with another account.
    user = db.scalar(
        select(User).where(
            User.id == claims.user_id, User.account_id == claims.account_id
        )
    )
    if user is None:
        logger.info("Access token refused: no matching user")
        raise _not_authenticated()
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_current_account(user: CurrentUser) -> Account:
    """The only way for a route to obtain the account it works on."""
    return user.account


CurrentAccount = Annotated[Account, Depends(get_current_account)]
