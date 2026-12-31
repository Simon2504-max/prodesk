import re
import uuid
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
)

PASSWORD_MIN_LENGTH = 10
# Bounds the work done by the password hash.
PASSWORD_MAX_LENGTH = 128

LowercaseEmail = Annotated[EmailStr, AfterValidator(str.lower)]
AccountName = Annotated[
    str,
    # PostgreSQL text cannot hold the NUL character.
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]+$"
    ),
]
RecordName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00]+$"
    ),
]
Phone = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=30, pattern=r"^[0-9 +\-()]+$"
    ),
]
Note = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00]+$"
    ),
]
Description = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]+$"
    ),
]
PaymentMethod = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=30, pattern=r"^[^\x00]+$"
    ),
]
PaymentNote = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]+$"
    ),
]
# Strict: 10.0, "100" and true are refused rather than converted.
PriceAgorot = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]
AmountAgorot = Annotated[int, Field(strict=True, ge=1, le=10_000_000)]


def _require_iso_format(value: Any) -> Any:
    # Pydantic would also accept a number of seconds, which carries no timezone.
    if not isinstance(value, str) or not re.match(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("not an ISO 8601 datetime")
    return value


def _to_utc(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError:
        raise ValueError("out of range") from None


# A datetime without a timezone is refused.
UtcDatetime = Annotated[
    AwareDatetime, BeforeValidator(_require_iso_format), AfterValidator(_to_utc)
]


def _require_iso_date(value: Any) -> Any:
    # Pydantic would also accept a number of seconds, or a datetime at midnight.
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("not an ISO 8601 date")
    return value


IsoDate = Annotated[date, BeforeValidator(_require_iso_date)]


class RequestModel(BaseModel):
    # Unknown fields are refused, so a client can never pass an account id.
    model_config = ConfigDict(extra="forbid")


class RegisterRequest(RequestModel):
    account_name: AccountName
    email: LowercaseEmail
    password: SecretStr = Field(
        min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH
    )


class LoginRequest(RequestModel):
    email: LowercaseEmail
    # No minimum here: a short password is simply a wrong password.
    password: SecretStr = Field(max_length=PASSWORD_MAX_LENGTH)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    created_at: datetime


class AccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    created_at: datetime


class MeResponse(BaseModel):
    user: UserOut
    account: AccountOut


class PageLimits(BaseModel):
    """Query parameters shared by the list endpoints."""

    limit: int = Field(default=50, ge=1, le=100)
    # Bounded because the database refuses integers over 64 bits.
    offset: int = Field(default=0, ge=0, le=1_000_000)


class PageParams(PageLimits):
    include_archived: bool = False


class UpdateModel(RequestModel):
    """Partial update: fields that were not sent stay unchanged.

    The None defaults are never applied. A field accepts an explicit null only when its
    type allows None, and null then clears it.
    """

    def changes(self) -> dict[str, Any]:
        return self.model_dump(exclude_unset=True)


class RecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ClientCreate(RequestModel):
    name: RecordName
    phone: Phone | None = None
    email: LowercaseEmail | None = None
    note: Note | None = None


class ClientUpdate(UpdateModel):
    name: RecordName = None
    phone: Phone | None = None
    email: LowercaseEmail | None = None
    note: Note | None = None


class ClientOut(RecordOut):
    phone: str | None
    email: str | None
    note: str | None


class ServiceCreate(RequestModel):
    name: RecordName
    default_price_agorot: PriceAgorot


class ServiceUpdate(UpdateModel):
    name: RecordName = None
    default_price_agorot: PriceAgorot = None


class ServiceOut(RecordOut):
    default_price_agorot: int


class AppointmentCreate(RequestModel):
    title: RecordName | None = None
    service_id: uuid.UUID
    starts_at: UtcDatetime
    ends_at: UtcDatetime
    note: Note | None = None


class AppointmentUpdate(UpdateModel):
    title: RecordName | None = None
    service_id: uuid.UUID = None
    starts_at: UtcDatetime = None
    ends_at: UtcDatetime = None
    note: Note | None = None


class AppointmentListParams(PageLimits):
    start: UtcDatetime = Field(alias="from")
    end: UtcDatetime = Field(alias="to")
    include_cancelled: bool = False


class AppointmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    service_id: uuid.UUID | None
    # Null for an old appointment without a service.
    service_name: str | None
    title: str | None
    # The title, or else the name of the service.
    display_title: str | None
    starts_at: datetime
    ends_at: datetime
    note: str | None
    status: Literal["scheduled", "cancelled"]
    cancelled_at: datetime | None
    created_at: datetime
    updated_at: datetime


Attendance = Literal["expected", "present", "absent"]


class AttendeeAdd(RequestModel):
    client_id: uuid.UUID


class AttendeeUpdate(RequestModel):
    attendance: Attendance


class AttendeeOut(BaseModel):
    client_id: uuid.UUID
    client_name: str
    attendance: Attendance
    # The active automatic charge of this client for this appointment.
    charge_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime


class AttendeeSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    client_id: uuid.UUID
    client_name: str
    attendance: Attendance


class AppointmentListItem(AppointmentOut):
    attendees: list[AttendeeSummary]


class AppointmentDetail(AppointmentOut):
    attendees: list[AttendeeOut]
    # Already paid on the active charges of this appointment, attendees or not.
    paid_agorot: int


PaymentStatus = Literal["unpaid", "partial", "paid"]


class ChargeCreate(RequestModel):
    client_id: uuid.UUID
    service_id: uuid.UUID | None = None
    appointment_id: uuid.UUID | None = None
    description: Description
    amount_agorot: AmountAgorot
    due_date: IsoDate | None = None
    period_start: IsoDate | None = None
    period_end: IsoDate | None = None


class ChargeUpdate(UpdateModel):
    description: Description = None
    amount_agorot: AmountAgorot = None
    due_date: IsoDate | None = None
    period_start: IsoDate | None = None
    period_end: IsoDate | None = None


class ChargeListParams(PageLimits):
    client_id: uuid.UUID | None = None
    payment_status: PaymentStatus | None = None
    overdue: bool = False
    due_from: IsoDate | None = None
    due_to: IsoDate | None = None
    include_void: bool = False


class ChargeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    client_id: uuid.UUID
    service_id: uuid.UUID | None
    appointment_id: uuid.UUID | None
    description: str
    amount_agorot: int
    paid_agorot: int
    remaining_agorot: int
    payment_status: PaymentStatus
    overdue: bool
    # The due date is after today, whatever is paid.
    upcoming: bool
    # The appointment is gone, but not this charge: it is to be reviewed.
    appointment_deleted: bool
    due_date: date | None
    period_start: date | None
    period_end: date | None
    source: Literal["manual", "auto"]
    status: Literal["active", "void"]
    voided_at: datetime | None
    created_at: datetime
    updated_at: datetime


class PaymentCreate(RequestModel):
    amount_agorot: AmountAgorot
    paid_on: IsoDate
    method: PaymentMethod | None = None
    note: PaymentNote | None = None


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    charge_id: uuid.UUID
    amount_agorot: int
    paid_on: date
    method: str | None
    note: str | None
    status: Literal["active", "void"]
    voided_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ChargeDetail(ChargeOut):
    payments: list[PaymentOut]


class BalanceListParams(PageLimits):
    only_unpaid: bool = False


class BalanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    client_id: uuid.UUID
    client_name: str
    total_due_agorot: int
    total_paid_agorot: int
    remaining_agorot: int
    # A part of what is due now.
    overdue_agorot: int
    # Together, these two are what remains. Without a due date, a charge is due now.
    due_now_agorot: int
    upcoming_agorot: int
    active_charge_count: int
