"""Utilitários compartilhados pelos serviços."""

from typing import TypeVar

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.domain import OPEN_LOAN_STATUSES
from app.core.errors import NotFoundError
from app.models import Contact, Item, Loan

T = TypeVar("T", Item, Contact, Loan)

NOT_FOUND_MESSAGES = {
    Item: "Objeto não encontrado.",
    Contact: "Amigo não encontrado.",
    Loan: "Empréstimo não encontrado.",
}


def get_owned(db: Session, model: type[T], entity_id: int, user_id: int, *, for_update: bool = False) -> T:
    """Busca um registro do Dono autenticado; 404 se não existir ou for de outro Dono."""
    stmt = select(model).where(model.id == entity_id, model.user_id == user_id)
    if for_update:
        stmt = stmt.with_for_update()
    entity = db.scalar(stmt)
    if entity is None:
        raise NotFoundError(NOT_FOUND_MESSAGES[model])
    return entity


def has_open_loan(db: Session, *, item_id: int | None = None, contact_id: int | None = None) -> bool:
    stmt = select(Loan.id).where(Loan.status.in_(OPEN_LOAN_STATUSES))
    if item_id is not None:
        stmt = stmt.where(Loan.item_id == item_id)
    if contact_id is not None:
        stmt = stmt.where(Loan.contact_id == contact_id)
    return bool(db.scalar(select(exists(stmt))))


def has_any_loan(db: Session, *, item_id: int | None = None, contact_id: int | None = None) -> bool:
    stmt = select(Loan.id)
    if item_id is not None:
        stmt = stmt.where(Loan.item_id == item_id)
    if contact_id is not None:
        stmt = stmt.where(Loan.contact_id == contact_id)
    return bool(db.scalar(select(exists(stmt))))


def commit(db: Session) -> None:
    """Confirma a transação e expira o cache da sessão: os triggers do banco
    podem ter alterado linhas (situação do objeto, lembretes, contadores)."""
    db.commit()
    db.expire_all()


def like_pattern(term: str) -> str:
    escaped = term.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
