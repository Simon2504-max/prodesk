import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app import appointments, records
from app.deps import CurrentAccount, SessionDep
from app.models import Appointment
from app.schemas import (
    AppointmentCreate,
    AppointmentListParams,
    AppointmentOut,
    AppointmentUpdate,
)

router = APIRouter(prefix="/appointments", tags=["appointments"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_appointment(
    body: AppointmentCreate, account: CurrentAccount, db: SessionDep
) -> AppointmentOut:
    appointment = appointments.create(db, account.id, body.model_dump())
    return AppointmentOut.model_validate(appointment)


@router.get("")
def list_appointments(
    params: Annotated[AppointmentListParams, Query()],
    account: CurrentAccount,
    db: SessionDep,
) -> list[AppointmentOut]:
    found = appointments.list_overlapping(db, account.id, **params.model_dump())
    return [AppointmentOut.model_validate(appointment) for appointment in found]


@router.get("/{appointment_id}")
def read_appointment(
    appointment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> AppointmentOut:
    appointment = records.get(db, Appointment, account.id, appointment_id)
    return AppointmentOut.model_validate(appointment)


@router.patch("/{appointment_id}")
def update_appointment(
    appointment_id: uuid.UUID,
    body: AppointmentUpdate,
    account: CurrentAccount,
    db: SessionDep,
) -> AppointmentOut:
    appointment = appointments.update(db, account.id, appointment_id, body.changes())
    return AppointmentOut.model_validate(appointment)


@router.post("/{appointment_id}/cancel")
def cancel_appointment(
    appointment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> AppointmentOut:
    appointment = appointments.set_cancelled(
        db, account.id, appointment_id, cancelled=True
    )
    return AppointmentOut.model_validate(appointment)


@router.post("/{appointment_id}/uncancel")
def uncancel_appointment(
    appointment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> AppointmentOut:
    appointment = appointments.set_cancelled(
        db, account.id, appointment_id, cancelled=False
    )
    return AppointmentOut.model_validate(appointment)
