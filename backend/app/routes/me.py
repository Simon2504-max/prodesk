from fastapi import APIRouter

from app.deps import CurrentAccount, CurrentUser
from app.schemas import AccountOut, MeResponse, UserOut

router = APIRouter(tags=["me"])


@router.get("/me")
def read_me(user: CurrentUser, account: CurrentAccount) -> MeResponse:
    return MeResponse(
        user=UserOut.model_validate(user),
        account=AccountOut.model_validate(account),
    )
