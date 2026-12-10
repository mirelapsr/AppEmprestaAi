"""Rotas de Objetos (Meu acervo)."""

from typing import Annotated

from fastapi import APIRouter, File, Query, Response, UploadFile, status

from app.api.deps import CurrentUser, DbSession, RefDate
from app.core.config import settings
from app.core.domain import Category, ItemStatus
from app.schemas.items import ItemCreate, ItemDetail, ItemRead, ItemRecover, ItemUpdate
from app.services import items as service

router = APIRouter(prefix="/items", tags=["Objetos"])

CONFLICT = {409: {"description": "Bloqueado por regra de negócio (ver `rule`)."}}


@router.get("", response_model=list[ItemRead], summary="Listar objetos")
def list_items(
    db: DbSession,
    user: CurrentUser,
    status_: Annotated[ItemStatus | None, Query(alias="status")] = None,
    category: Category | None = None,
    search: Annotated[str | None, Query(max_length=100, description="Nome, código ou descrição.")] = None,
    loanable: Annotated[
        bool | None, Query(description="true: apenas objetos elegíveis para novo empréstimo (RN01).")
    ] = None,
):
    return service.list_items(db, user, status=status_, category=category, search=search, loanable=loanable)


@router.post("", response_model=ItemRead, status_code=status.HTTP_201_CREATED, summary="Cadastrar objeto")
def create_item(data: ItemCreate, db: DbSession, user: CurrentUser):
    return service.create_item(db, user, data)


@router.get("/{item_id}", response_model=ItemDetail, summary="Objeto com cartão de biblioteca")
def get_item(item_id: int, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.get_item_detail(db, user, item_id, ref)


@router.put("/{item_id}", response_model=ItemRead, responses=CONFLICT, summary="Editar objeto")
def update_item(item_id: int, data: ItemUpdate, db: DbSession, user: CurrentUser):
    return service.update_item(db, user, item_id, data)


@router.put(
    "/{item_id}/photo",
    response_model=ItemRead,
    responses={422: {"description": "Tipo não permitido, arquivo vazio ou acima do limite."}},
    summary="Enviar foto do objeto (multipart/form-data)",
    description=(
        f"Campo `file`: JPEG, PNG ou WebP de até {settings.MAX_UPLOAD_MB} MB. "
        "Substitui a foto atual; o arquivo é salvo com nome UUID e servido em `/uploads/items/`."
    ),
)
def upload_item_photo(
    item_id: int,
    db: DbSession,
    user: CurrentUser,
    file: Annotated[UploadFile, File(description="Imagem JPEG, PNG ou WebP.")],
):
    try:
        return service.set_item_photo(db, user, item_id, file.file, file.content_type)
    finally:
        file.file.close()


@router.delete("/{item_id}/photo", response_model=ItemRead, summary="Remover foto do objeto")
def delete_item_photo(item_id: int, db: DbSession, user: CurrentUser):
    return service.remove_item_photo(db, user, item_id)


@router.patch("/{item_id}/archive", response_model=ItemRead, responses=CONFLICT, summary="Arquivar objeto (RN03)")
def archive_item(item_id: int, db: DbSession, user: CurrentUser):
    return service.archive_item(db, user, item_id)


@router.patch("/{item_id}/unarchive", response_model=ItemRead, responses=CONFLICT, summary="Desarquivar objeto")
def unarchive_item(item_id: int, db: DbSession, user: CurrentUser):
    return service.unarchive_item(db, user, item_id)


@router.patch(
    "/{item_id}/recover", response_model=ItemDetail, responses=CONFLICT, summary="Recuperar objeto Perdido (RN17)"
)
def recover_item(item_id: int, data: ItemRecover, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.recover_item(db, user, item_id, data, ref)


@router.delete(
    "/{item_id}", status_code=status.HTTP_204_NO_CONTENT, responses=CONFLICT, summary="Excluir objeto sem histórico"
)
def delete_item(item_id: int, db: DbSession, user: CurrentUser) -> Response:
    service.delete_item(db, user, item_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
