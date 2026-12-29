from fastapi import APIRouter, HTTPException, status

from app import accounts
from app.deps import SessionDep, SettingsDep
from app.schemas import (
    AccountOut,
    LoginRequest,
    MeResponse,
    RegisterRequest,
    TokenResponse,
    UserOut,
)
from app.security import AccessTokenClaims, create_access_token

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest, db: SessionDep) -> MeResponse:
    try:
        user = accounts.register(
            db,
            account_name=body.account_name,
            email=body.email,
            password=body.password.get_secret_value(),
        )
    except accounts.EmailAlreadyRegistered:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Registration failed"
        ) from None
    return MeResponse(
        user=UserOut.model_validate(user),
        account=AccountOut.model_validate(user.account),
    )


@router.post("/login")
def login(body: LoginRequest, db: SessionDep, settings: SettingsDep) -> TokenResponse:
    try:
        user = accounts.authenticate(
            db, email=body.email, password=body.password.get_secret_value()
        )
    except accounts.InvalidCredentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None
    token = create_access_token(
        AccessTokenClaims(user_id=user.id, account_id=user.account_id),
        settings.secret_key.get_secret_value(),
    )
    return TokenResponse(access_token=token)
