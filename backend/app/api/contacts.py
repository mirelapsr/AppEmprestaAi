"""Rotas de Amigos (contatos)."""

from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.contacts import ContactCreate, ContactRead, ContactUpdate
from app.services import contacts as service

router = APIRouter(prefix="/contacts", tags=["Amigos"])

CONFLICT = {409: {"description": "Bloqueado por regra de negócio (ver `rule`)."}}


@router.get("", response_model=list[ContactRead], summary="Listar amigos")
def list_contacts(
    db: DbSession,
    user: CurrentUser,
    search: Annotated[str | None, Query(max_length=100, description="Nome, telefone ou e-mail.")] = None,
    archived: bool | None = None,
    selectable: Annotated[
        bool | None, Query(description="true: apenas amigos elegíveis para novo empréstimo (RN03/RN04).")
    ] = None,
):
    return service.list_contacts(db, user, search=search, archived=archived, selectable=selectable)


@router.post("", response_model=ContactRead, status_code=status.HTTP_201_CREATED, summary="Cadastrar amigo")
def create_contact(data: ContactCreate, db: DbSession, user: CurrentUser):
    return service.create_contact(db, user, data)


@router.get("/{contact_id}", response_model=ContactRead, summary="Detalhar amigo")
def get_contact(contact_id: int, db: DbSession, user: CurrentUser):
    return service.get_contact(db, user, contact_id)


@router.put("/{contact_id}", response_model=ContactRead, responses=CONFLICT, summary="Editar amigo")
def update_contact(contact_id: int, data: ContactUpdate, db: DbSession, user: CurrentUser):
    return service.update_contact(db, user, contact_id, data)


@router.patch("/{contact_id}/archive", response_model=ContactRead, responses=CONFLICT, summary="Arquivar amigo (RN03)")
def archive_contact(contact_id: int, db: DbSession, user: CurrentUser):
    return service.archive_contact(db, user, contact_id)


@router.patch("/{contact_id}/unarchive", response_model=ContactRead, responses=CONFLICT, summary="Desarquivar amigo")
def unarchive_contact(contact_id: int, db: DbSession, user: CurrentUser):
    return service.unarchive_contact(db, user, contact_id)


@router.post(
    "/{contact_id}/anonymize", response_model=ContactRead, responses=CONFLICT, summary="Anonimizar amigo — LGPD (RN04)"
)
def anonymize_contact(contact_id: int, db: DbSession, user: CurrentUser):
    return service.anonymize_contact(db, user, contact_id)


@router.delete(
    "/{contact_id}", status_code=status.HTTP_204_NO_CONTENT, responses=CONFLICT, summary="Excluir amigo sem histórico"
)
def delete_contact(contact_id: int, db: DbSession, user: CurrentUser) -> Response:
    service.delete_contact(db, user, contact_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
