import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app import records
from app.deps import CurrentAccount, SessionDep
from app.models import Client
from app.schemas import ClientCreate, ClientOut, ClientUpdate, PageParams

router = APIRouter(prefix="/clients", tags=["clients"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_client(body: ClientCreate, account: CurrentAccount, db: SessionDep) -> ClientOut:
    client = records.create(db, Client, account.id, body.model_dump())
    return ClientOut.model_validate(client)


@router.get("")
def list_clients(
    page: Annotated[PageParams, Query()], account: CurrentAccount, db: SessionDep
) -> list[ClientOut]:
    clients = records.list_records(db, Client, account.id, **page.model_dump())
    return [ClientOut.model_validate(client) for client in clients]


@router.get("/{client_id}")
def read_client(client_id: uuid.UUID, account: CurrentAccount, db: SessionDep) -> ClientOut:
    return ClientOut.model_validate(records.get(db, Client, account.id, client_id))


@router.patch("/{client_id}")
def update_client(
    client_id: uuid.UUID, body: ClientUpdate, account: CurrentAccount, db: SessionDep
) -> ClientOut:
    client = records.update(db, Client, account.id, client_id, body.changes())
    return ClientOut.model_validate(client)


@router.post("/{client_id}/archive")
def archive_client(
    client_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> ClientOut:
    client = records.set_archived(db, Client, account.id, client_id, archived=True)
    return ClientOut.model_validate(client)


@router.post("/{client_id}/unarchive")
def unarchive_client(
    client_id: uuid.UUID, account: CurrentAccount, db: SessionDep
) -> ClientOut:
    client = records.set_archived(db, Client, account.id, client_id, archived=False)
    return ClientOut.model_validate(client)
