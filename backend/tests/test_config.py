import secrets
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import make_url

from app.config import Settings, get_settings
from app.main import app


@pytest.fixture
def fresh_settings() -> Iterator[None]:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def build(**overrides: object) -> Settings:
    values = {
        "postgres_user": "demo",
        "postgres_password": "demo",
        "postgres_db": "demo",
        "secret_key": secrets.token_urlsafe(32),
    }
    return Settings(_env_file=None, **(values | overrides))


def test_secret_key_of_32_random_bytes_is_accepted() -> None:
    key = secrets.token_urlsafe(32)

    assert build(secret_key=key).secret_key.get_secret_value() == key


@pytest.mark.parametrize("key", ["", "change-me-see-readme", secrets.token_urlsafe(31)])
def test_weak_secret_key_is_refused_and_not_shown(key: str) -> None:
    with pytest.raises(ValidationError) as error:
        build(secret_key=key)

    if key:
        assert key not in str(error.value)


def test_missing_secret_key_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SECRET_KEY")

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None, postgres_user="demo", postgres_password="demo", postgres_db="demo"
        )


def test_app_does_not_start_with_a_weak_secret_key(
    monkeypatch: pytest.MonkeyPatch, fresh_settings: None
) -> None:
    monkeypatch.setenv("SECRET_KEY", "too-short")

    with pytest.raises(ValidationError), TestClient(app):
        pass


def test_database_url_supports_special_characters_in_password() -> None:
    password = "p@ss/w:rd%40#?&= +"

    url = build(postgres_password=password, postgres_host="db").database_url

    parsed = make_url(url.render_as_string(hide_password=False))
    assert parsed.password == password
    assert parsed.host == "db"
    assert parsed.database == "demo"
    assert password not in str(url)
