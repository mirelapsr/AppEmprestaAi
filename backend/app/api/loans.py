"""Rotas de Empréstimos.

Todas aceitam `simulated_date` (query): a ação é avaliada e registrada nessa
data de referência em America/Sao_Paulo; sem ela, vale a data atual. Datas
passadas valem sempre; futuras, só com DEMO_MODE. As datas do próprio registro
(saída, devolução, perda) podem ser passadas, nunca posteriores à referência.
"""

from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession, RefDate
from app.core.domain import LoanStatus
from app.schemas.loans import LoanCreate, LoanLost, LoanPartialReturn, LoanRead, LoanRenew, LoanReturn
from app.services import loans as service

router = APIRouter(prefix="/loans", tags=["Empréstimos"])

CONFLICT = {
    409: {"description": "Bloqueado por regra de negócio (ver `rule`)."},
    422: {"description": "Dados fora das regras (ex.: prazo fora de 1–365 dias)."},
}


@router.get("", response_model=list[LoanRead], summary="Listar empréstimos")
def list_loans(
    db: DbSession,
    user: CurrentUser,
    ref: RefDate,
    status_: Annotated[
        LoanStatus | None,
        Query(alias="status", description="Situação na data de referência (Ativo/Atrasado calculados, RN08)."),
    ] = None,
    search: Annotated[str | None, Query(max_length=100, description="Objeto, código, amigo ou descrição.")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return service.list_loans(db, user, ref, status=status_, search=search, limit=limit, offset=offset)


@router.post("", response_model=LoanRead, status_code=status.HTTP_201_CREATED, responses=CONFLICT,
             summary="Registrar empréstimo")
def create_loan(data: LoanCreate, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.create_loan(db, user, data, ref)


@router.get("/{loan_id}", response_model=LoanRead, summary="Detalhar empréstimo")
def get_loan(loan_id: int, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.get_loan(db, user, loan_id, ref)


@router.patch("/{loan_id}/renew", response_model=LoanRead, responses=CONFLICT, summary="Renovar (RN10–RN12)")
def renew_loan(loan_id: int, data: LoanRenew, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.renew_loan(db, user, loan_id, data, ref)


@router.patch("/{loan_id}/return", response_model=LoanRead, responses=CONFLICT,
              summary="Registrar devolução total (RN13, RN14)")
def return_loan(loan_id: int, data: LoanReturn, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.return_loan(db, user, loan_id, data, ref)


@router.post("/{loan_id}/partial-return", response_model=LoanRead, status_code=status.HTTP_201_CREATED,
             responses=CONFLICT, summary="Registrar devolução parcial de conjunto (RN15)")
def partial_return(loan_id: int, data: LoanPartialReturn, db: DbSession, user: CurrentUser, ref: RefDate):
    return service.partial_return(db, user, loan_id, data, ref)


@router.patch("/{loan_id}/lost", response_model=LoanRead, responses=CONFLICT,
              summary="Declarar como Perdido (RN16)")
def mark_lost(loan_id: int, db: DbSession, user: CurrentUser, ref: RefDate, data: LoanLost | None = None):
    # Corpo opcional: sem `lost_date`, a perda é registrada na data de referência.
    return service.mark_lost(db, user, loan_id, ref, data.lost_date if data else None)
