import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings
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


app = FastAPI(title="ProDesk API", lifespan=lifespan)
register_error_handlers(app)
app.include_router(auth.router)
app.include_router(me.router)
app.include_router(clients.router)
app.include_router(services.router)
app.include_router(appointments.router)
app.include_router(charges.router)
app.include_router(payments.router)
app.include_router(balances.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
