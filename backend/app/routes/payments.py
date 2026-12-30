import uuid

from fastapi import APIRouter

from app import charges
from app.deps import CurrentAccount, SessionDep
from app.schemas import PaymentOut

router = APIRouter(prefix="/payments", tags=["payments"])


@router.post("/{payment_id}/void")
def void_payment(
    payment_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> PaymentOut:
    payment = charges.void_payment(db, account.id, payment_id)
    return PaymentOut.model_validate(payment)
