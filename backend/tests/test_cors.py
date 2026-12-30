import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from pydantic import ValidationError

from app.config import CorsSettings
from app.main import create_app

ALLOWED = "http://localhost:5173"
OTHER = "http://evil.example.com"


def client(*origins: str) -> TestClient:
    return TestClient(create_app(list(origins)))


def preflight(
    origin: str, *, method: str = "POST", headers: str = "authorization,content-type"
) -> Response:
    return client(ALLOWED).options(
        "/auth/login",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


def test_allowed_origin_gets_cors_headers_without_credentials() -> None:
    response = client(ALLOWED).get("/health", headers={"Origin": ALLOWED})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ALLOWED
    assert "access-control-allow-credentials" not in response.headers


@pytest.mark.parametrize("origin", [OTHER, "http://localhost:5174", "https://localhost:5173"])
def test_other_origin_gets_no_cors_headers(origin: str) -> None:
    response = client(ALLOWED).get("/health", headers={"Origin": origin})

    assert "access-control-allow-origin" not in response.headers


def test_no_origin_is_allowed_by_default() -> None:
    response = client().get("/health", headers={"Origin": ALLOWED})

    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("method", ["GET", "POST", "PATCH", "DELETE"])
def test_preflight_from_the_allowed_origin_is_accepted(method: str) -> None:
    response = preflight(ALLOWED, method=method)

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ALLOWED


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_preflight_from_another_origin_is_refused(method: str) -> None:
    response = preflight(OTHER, method=method)

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_preflight_refuses_unused_methods_and_headers() -> None:
    assert preflight(ALLOWED, method="PUT").status_code == 400
    assert preflight(ALLOWED, headers="x-other").status_code == 400


@pytest.mark.parametrize(
    ("value", "origins"),
    [
        ("", []),
        (ALLOWED, [ALLOWED]),
        (f" {ALLOWED} , https://app.example.com,", [ALLOWED, "https://app.example.com"]),
    ],
)
def test_origins_are_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch, value: str, origins: list[str]
) -> None:
    monkeypatch.setenv("CORS_ORIGINS", value)

    assert CorsSettings(_env_file=None).origins == origins


def test_default_is_no_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    assert CorsSettings(_env_file=None).origins == []


@pytest.mark.parametrize(
    "value",
    ["*", "localhost:5173", f"{ALLOWED}/", f"{ALLOWED}/app", "null", f"{ALLOWED},*"],
)
def test_unsafe_or_malformed_origins_are_refused(value: str) -> None:
    with pytest.raises(ValidationError):
        CorsSettings(_env_file=None, cors_origins=value)
