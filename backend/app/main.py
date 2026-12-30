import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import CorsSettings, get_settings
from app.errors import register_error_handlers
from app.routes import (
    appointments,
    auth,
    balances,
    charges,
    clients,
    me,
    payments,
    services,
)

# Uvicorn only configures its own loggers; without this, our INFO messages are lost.
logging.basicConfig(level=logging.INFO, format="%(levelname)s: [%(name)s] %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Refuse to start with missing or weak settings.
    get_settings()
    yield


def health() -> dict[str, str]:
    return {"status": "ok"}


def create_app(cors_origins: list[str]) -> FastAPI:
    app = FastAPI(title="ProDesk API", lifespan=lifespan)
    # Only what the web application uses today. The token travels in a header, so
    # cookies and other credentials are never allowed.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        allow_credentials=False,
    )
    register_error_handlers(app)
    app.include_router(auth.router)
    app.include_router(me.router)
    app.include_router(clients.router)
    app.include_router(services.router)
    app.include_router(appointments.router)
    app.include_router(charges.router)
    app.include_router(payments.router)
    app.include_router(balances.router)
    app.add_api_route("/health", health)
    return app


app = create_app(CorsSettings().origins)
