import re
from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

# Repository root when running from a checkout. In the Docker image the file does not
# exist and the settings come from the environment only.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"

# 32 random bytes are 43 characters in unpadded base64url (and 64 in hexadecimal).
MIN_SECRET_KEY_LENGTH = 43


# An origin is a scheme, a host and an optional port: no path, no wildcard.
ORIGIN_PATTERN = re.compile(r"https?://[a-z0-9.\-]+(:[0-9]{1,5})?")


class CorsSettings(BaseSettings):
    """Origins allowed to call the API from a browser.

    Separate from Settings because middleware is added when the app is created, before
    the required settings are read.
    """

    model_config = SettingsConfigDict(
        env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore"
    )

    # Comma separated. Empty: no other origin is allowed.
    cors_origins: str = ""

    @field_validator("cors_origins")
    @classmethod
    def origins_must_be_exact(cls, value: str) -> str:
        for origin in _split(value):
            if not ORIGIN_PATTERN.fullmatch(origin):
                raise ValueError("CORS_ORIGINS must list origins such as http://localhost:5173")
        return value

    @property
    def origins(self) -> list[str]:
        return _split(self.cors_origins)


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    postgres_user: str
    postgres_password: SecretStr
    postgres_db: str
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432
    secret_key: SecretStr

    @field_validator("secret_key")
    @classmethod
    def secret_key_must_be_long_enough(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < MIN_SECRET_KEY_LENGTH:
            raise ValueError("SECRET_KEY must hold at least 32 random bytes (see README)")
        return value

    @property
    def database_url(self) -> URL:
        # URL.create escapes special characters in the user name and password.
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
