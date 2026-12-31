import uuid
from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app import appointments, auto_charges, charges, records
from app.deps import CurrentAccount, SessionDep
from app.models import Appointment, AppointmentAttendee
from app.schemas import (
    AppointmentCreate,
    AppointmentDetail,
    AppointmentListItem,
    AppointmentListParams,
    AppointmentOut,
    AppointmentUpdate,
    AttendeeAdd,
    AttendeeOut,
    AttendeeSummary,
    AttendeeUpdate,
)

router = APIRouter(prefix="/appointments", tags=["appointments"])


def _attendees_out(
    db: SessionDep,
    account: CurrentAccount,
    appointment_id: uuid.UUID,
    attendees: Sequence[AppointmentAttendee],
) -> list[AttendeeOut]:
    charge_ids = auto_charges.active_ids(db, account.id, appointment_id)
    return [
        AttendeeOut(
            client_id=attendee.client_id,
            client_name=attendee.client_name,
            attendance=attendee.attendance,
            charge_id=charge_ids.get(attendee.client_id),
            created_at=attendee.created_at,
            updated_at=attendee.updated_at,
        )
        for attendee in attendees
    ]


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
) -> list[AppointmentListItem]:
    found = appointments.list_overlapping(db, account.id, **params.model_dump())
    attendees = appointments.attendees_by_appointment(
        db, account.id, [appointment.id for appointment in found]
    )
    return [
        AppointmentListItem(
            **AppointmentOut.model_validate(appointment).model_dump(),
            attendees=[
                AttendeeSummary.model_validate(attendee)
                for attendee in attendees.get(appointment.id, [])
            ],
        )
        for appointment in found
    ]


@router.get("/{appointment_id}")
def read_appointment(
    appointment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> AppointmentDetail:
    appointment = records.get(db, Appointment, account.id, appointment_id)
    attendees = appointments.list_attendees(db, account.id, appointment_id)
    return AppointmentDetail(
        **AppointmentOut.model_validate(appointment).model_dump(),
        attendees=_attendees_out(db, account, appointment_id, attendees),
        paid_agorot=charges.paid_for_appointment(db, account.id, appointment_id),
    )


@router.patch("/{appointment_id}")
def update_appointment(
    appointment_id: uuid.UUID,
    body: AppointmentUpdate,
    account: CurrentAccount,
    db: SessionDep,
) -> AppointmentOut:
    appointment = appointments.update(db, account.id, appointment_id, body.changes())
    return AppointmentOut.model_validate(appointment)


@router.delete("/{appointment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_appointment(
    appointment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> None:
    appointments.delete(db, account.id, appointment_id)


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


@router.post(
    "/{appointment_id}/attendees",
    status_code=status.HTTP_201_CREATED,
    responses={200: {"model": AttendeeOut, "description": "Already an attendee"}},
)
def add_attendee(
    appointment_id: uuid.UUID,
    body: AttendeeAdd,
    account: CurrentAccount,
    db: SessionDep,
    response: Response,
) -> AttendeeOut:
    attendee, added = appointments.add_attendee(
        db, account.id, appointment_id, body.client_id
    )
    if not added:
        response.status_code = status.HTTP_200_OK
    (shown,) = _attendees_out(db, account, appointment_id, [attendee])
    return shown


@router.patch("/{appointment_id}/attendees/{client_id}")
def set_attendance(
    appointment_id: uuid.UUID,
    client_id: uuid.UUID,
    body: AttendeeUpdate,
    account: CurrentAccount,
    db: SessionDep,
) -> AttendeeOut:
    attendee = appointments.set_attendance(
        db, account.id, appointment_id, client_id, body.attendance
    )
    (shown,) = _attendees_out(db, account, appointment_id, [attendee])
    return shown


@router.delete(
    "/{appointment_id}/attendees/{client_id}", status_code=status.HTTP_204_NO_CONTENT
)
def remove_attendee(
    appointment_id: uuid.UUID,
    client_id: uuid.UUID,
    account: CurrentAccount,
    db: SessionDep,
) -> None:
    appointments.remove_attendee(db, account.id, appointment_id, client_id)
