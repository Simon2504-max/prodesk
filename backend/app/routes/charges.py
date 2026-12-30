import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app import charges
from app.deps import CurrentAccount, SessionDep
from app.schemas import (
    ChargeCreate,
    ChargeDetail,
    ChargeListParams,
    ChargeOut,
    ChargeUpdate,
    PaymentCreate,
    PaymentOut,
)

router = APIRouter(prefix="/charges", tags=["charges"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_charge(body: ChargeCreate, account: CurrentAccount, db: SessionDep) -> ChargeOut:
    return ChargeOut.model_validate(charges.create(db, account.id, body.model_dump()))


@router.get("")
def list_charges(
    params: Annotated[ChargeListParams, Query()], account: CurrentAccount, db: SessionDep
) -> list[ChargeOut]:
    found = charges.list_charges(db, account.id, **params.model_dump())
    return [ChargeOut.model_validate(charge) for charge in found]


@router.get("/{charge_id}")
def read_charge(
    charge_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> ChargeDetail:
    charge = charges.get(db, account.id, charge_id)
    payments = charges.list_payments(db, account.id, charge_id)
    return ChargeDetail(
        **ChargeOut.model_validate(charge).model_dump(),
        payments=[PaymentOut.model_validate(payment) for payment in payments],
    )


@router.patch("/{charge_id}")
def update_charge(
    charge_id: uuid.UUID, body: ChargeUpdate, account: CurrentAccount, db: SessionDep
) -> ChargeOut:
    charge = charges.update(db, account.id, charge_id, body.changes())
    return ChargeOut.model_validate(charge)


@router.post("/{charge_id}/void")
def void_charge(charge_id: uuid.UUID, account: CurrentAccount, db: SessionDep) -> ChargeOut:
    return ChargeOut.model_validate(charges.void(db, account.id, charge_id))


@router.post("/{charge_id}/payments", status_code=status.HTTP_201_CREATED)
def add_payment(
    charge_id: uuid.UUID, body: PaymentCreate, account: CurrentAccount, db: SessionDep
) -> PaymentOut:
    payment = charges.add_payment(db, account.id, charge_id, body.model_dump())
    return PaymentOut.model_validate(payment)
