"""Schemas do Empréstimo."""

from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.domain import (
    MAX_LOAN_DAYS,
    Category,
    ConservationState,
    ItemStatus,
    LoanStatus,
    ReturnCondition,
)
from app.schemas.history import AdjustmentRead, RenewalRead


def _strip(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


class LoanCreate(BaseModel):
    item_id: int
    contact_id: int
    description: str | None = Field(default=None, max_length=1000)
    loan_date: date | None = Field(default=None, description="Data de saída. Padrão: data de referência.")
    due_date: date | None = Field(default=None, description="Prazo explícito (sobrescreve o padrão da RN05).")
    days: int | None = Field(
        default=None, ge=1, le=MAX_LOAN_DAYS, description="Prazo em dias a partir da saída (alternativa a due_date)."
    )

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str | None) -> str | None:
        return _strip(value)

    @model_validator(mode="after")
    def due_date_or_days(self):
        if self.due_date is not None and self.days is not None:
            raise ValueError("Informe o prazo por data (due_date) ou por dias (days), não ambos.")
        return self


class LoanRenew(BaseModel):
    days_added: int = Field(ge=1, le=MAX_LOAN_DAYS, description="Dias a somar à data de referência (RN12).")


class LoanReturn(BaseModel):
    return_condition: ReturnCondition = Field(description="Estado de devolução obrigatório (RN13).")
    return_date: date | None = Field(default=None, description="Data real da devolução. Padrão: data de referência.")


class LoanLost(BaseModel):
    lost_date: date | None = Field(
        default=None,
        description="Data em que a perda ocorreu (entre a saída e hoje). Padrão: data de referência.",
    )


class LoanPartialReturn(BaseModel):
    description: str = Field(
        min_length=3,
        max_length=1000,
        description="Descrição do saldo pendente (RN15).",
        examples=["Devolvidos os volumes 1 a 5. Pendentes: volumes 6 e 7."],
    )

    @field_validator("description")
    @classmethod
    def require_description(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Descreva o saldo pendente do conjunto (RN15).")
        return value


class LoanItemSummary(BaseModel):
    id: int
    code: str
    name: str
    category: Category
    is_set: bool
    conservation_state: ConservationState
    status: ItemStatus
    last_damage_alert: str | None


class LoanContactSummary(BaseModel):
    id: int
    name: str  # "Contato Removido" após anonimização (RN04)
    anonymized: bool
    archived: bool


class LoanRead(BaseModel):
    id: int
    item: LoanItemSummary
    contact: LoanContactSummary
    description: str | None
    loan_date: date
    due_date: date
    due_at: datetime = Field(description="Instante do vencimento: 23:59:59 em America/Sao_Paulo (RN06).")
    max_due_date: date = Field(description="Prazo máximo acumulado: saída + 365 dias (RN07).")
    return_date: date | None
    return_condition: ReturnCondition | None
    lost_date: date | None
    status: LoanStatus = Field(description="Situação gravada no banco.")
    effective_status: LoanStatus = Field(description="Situação na data de referência (RN08).")
    reference_date: date
    days_overdue: int
    suggest_mark_lost: bool = Field(description="Atraso superior a 30 dias (RN16): sugerir 'Declarar como Perdido'.")
    renewals_count: int
    renewals_left: int
    renewals: list[RenewalRead]
    adjustments: list[AdjustmentRead]
    created_at: datetime
