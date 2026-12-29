from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import URL, Engine, create_engine
from sqlalchemy.orm import Session

from app.config import get_settings


def build_engine(url: URL) -> Engine:
    return create_engine(
        url,
        # Keep emails and password hashes out of error messages and logs.
        hide_parameters=True,
        pool_pre_ping=True,
        # Timestamps come back from the database in UTC.
        connect_args={"options": "-c timezone=utc"},
    )


@lru_cache
def get_engine() -> Engine:
    return build_engine(get_settings().database_url)


def get_session() -> Iterator[Session]:
    with Session(get_engine(), expire_on_commit=False) as session:
        yield session
