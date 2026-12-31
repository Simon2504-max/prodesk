"""Every business route refuses a missing, invalid or expired token."""

import re
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.security import AccessTokenClaims, create_access_token

# Read from the application, so that a new route cannot be forgotten here.
OPERATIONS = [
    (method.upper(), path)
    for path, operations in app.openapi()["paths"].items()
    if path not in {"/health", "/auth/register", "/auth/login"}
    for method in operations
]


def test_business_routes_are_covered() -> None:
    paths = {path for _, path in OPERATIONS}
    for resource, record_id in (("clients", "client_id"), ("services", "service_id")):
        assert paths >= {
            f"/{resource}",
            f"/{resource}/{{{record_id}}}",
            f"/{resource}/{{{record_id}}}/archive",
            f"/{resource}/{{{record_id}}}/unarchive",
        }
    assert paths >= {
        "/appointments",
        "/appointments/{appointment_id}",
        "/appointments/{appointment_id}/cancel",
        "/appointments/{appointment_id}/uncancel",
        "/appointments/{appointment_id}/attendees",
        "/appointments/{appointment_id}/attendees/{client_id}",
        "/charges",
        "/charges/{charge_id}",
        "/charges/{charge_id}/void",
        "/charges/{charge_id}/payments",
        "/payments/{payment_id}/void",
        "/balances",
    }
    assert ("DELETE", "/appointments/{appointment_id}") in OPERATIONS


@pytest.mark.parametrize(("method", "path"), OPERATIONS)
def test_token_is_required(
    client: TestClient, register: Callable, method: str, path: str
) -> None:
    registered = register()
    expired = create_access_token(
        AccessTokenClaims(
            user_id=uuid.UUID(registered["user"]["id"]),
            account_id=uuid.UUID(registered["account"]["id"]),
        ),
        get_settings().secret_key.get_secret_value(),
        now=datetime.now(UTC) - timedelta(minutes=31),
    )
    url = re.sub(r"{\w+}", str(uuid.uuid4()), path)

    for headers in (
        {},
        {"Authorization": "Bearer not-a-token"},
        {"Authorization": f"Bearer {expired}"},
    ):
        response = client.request(method, url, headers=headers)
        assert response.status_code == 401
        assert response.json() == {"detail": "Not authenticated"}
