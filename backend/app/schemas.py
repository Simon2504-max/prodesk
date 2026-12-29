import uuid
from datetime import datetime
from typing import Annotated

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
