import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.appointments import InvalidPeriod, RuleConflict
from app.records import RecordNotFound

logger = logging.getLogger(__name__)


def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # The default FastAPI response repeats the submitted values, passwords included.
    # Return only which field is wrong and a stable code the frontend can translate.
    detail = [
        {
            "field": ".".join(p for p in error["loc"][1:] if isinstance(p, str)) or "body",
            "code": error["type"],
        }
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detail})


def _record_not_found(_: Request, __: Exception) -> JSONResponse:
    return JSONResponse(status_code=404, content={"detail": "Not found"})


def _rule_conflict(_: Request, exc: RuleConflict) -> JSONResponse:
    logger.info("Refused: %s", exc)
    return JSONResponse(status_code=409, content={"detail": "Conflict"})


def _invalid_period(_: Request, exc: InvalidPeriod) -> JSONResponse:
    detail = [{"field": exc.field, "code": exc.code}]
    return JSONResponse(status_code=422, content={"detail": detail})


def _unexpected_error(_: Request, __: Exception) -> JSONResponse:
    # Starlette re-raises the exception after this response, so the server logs it.
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(RecordNotFound, _record_not_found)
    app.add_exception_handler(RuleConflict, _rule_conflict)
    app.add_exception_handler(InvalidPeriod, _invalid_period)
    app.add_exception_handler(Exception, _unexpected_error)
