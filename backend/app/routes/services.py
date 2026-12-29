import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app import records
from app.deps import CurrentAccount, SessionDep
from app.models import Service
from app.schemas import PageParams, ServiceCreate, ServiceOut, ServiceUpdate

router = APIRouter(prefix="/services", tags=["services"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_service(body: ServiceCreate, account: CurrentAccount, db: SessionDep) -> ServiceOut:
    service = records.create(db, Service, account.id, body.model_dump())
    return ServiceOut.model_validate(service)


@router.get("")
def list_services(
    page: Annotated[PageParams, Query()], account: CurrentAccount, db: SessionDep
) -> list[ServiceOut]:
    services = records.list_records(db, Service, account.id, **page.model_dump())
    return [ServiceOut.model_validate(service) for service in services]


@router.get("/{service_id}")
def read_service(service_id: uuid.UUID, account: CurrentAccount, db: SessionDep) -> ServiceOut:
    return ServiceOut.model_validate(records.get(db, Service, account.id, service_id))


@router.patch("/{service_id}")
def update_service(
    service_id: uuid.UUID, body: ServiceUpdate, account: CurrentAccount, db: SessionDep
) -> ServiceOut:
    service = records.update(db, Service, account.id, service_id, body.changes())
    return ServiceOut.model_validate(service)


@router.post("/{service_id}/archive")
def archive_service(
    service_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> ServiceOut:
    service = records.set_archived(db, Service, account.id, service_id, archived=True)
    return ServiceOut.model_validate(service)


@router.post("/{service_id}/unarchive")
def unarchive_service(
    service_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> ServiceOut:
    service = records.set_archived(db, Service, account.id, service_id, archived=False)
    return ServiceOut.model_validate(service)
