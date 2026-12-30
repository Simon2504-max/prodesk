from typing import Annotated

from fastapi import APIRouter, Query

from app import charges
from app.deps import CurrentAccount, SessionDep
from app.schemas import BalanceListParams, BalanceOut

router = APIRouter(prefix="/balances", tags=["balances"])


@router.get("")
def list_balances(
    params: Annotated[BalanceListParams, Query()], account: CurrentAccount, db: SessionDep
) -> list[BalanceOut]:
    found = charges.list_balances(db, account.id, **params.model_dump())
    return [BalanceOut.model_validate(balance) for balance in found]
