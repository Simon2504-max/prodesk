import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    BaseModel,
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
# Strict: 10.0, "100" and true are refused rather than converted.
PriceAgorot = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]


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


class PageParams(BaseModel):
    """Query parameters shared by the list endpoints."""

    include_archived: bool = False
    limit: int = Field(default=50, ge=1, le=100)
    # Bounded because the database refuses integers over 64 bits.
    offset: int = Field(default=0, ge=0, le=1_000_000)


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
