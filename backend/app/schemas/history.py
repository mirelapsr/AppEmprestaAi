"""Schemas de renovações, ajustes de histórico, linha do tempo e lembretes."""

from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.domain import AdjustmentType, ConservationState, ReminderType


class RenewalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    loan_id: int
    days_added: int
    previous_due_date: date
    new_due_date: date
    renewed_at: datetime


class AdjustmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    item_id: int
    loan_id: int | None
    adjustment_type: AdjustmentType
    description: str | None
    recovered_conservation_state: ConservationState | None
    recorded_at: datetime


HistoryEventType = Literal[
    "Empréstimo", "Renovação", "Devolução Parcial", "Devolução", "Perda", "Recuperação"
]


class HistoryEvent(BaseModel):
    """Uma linha da linha do tempo (histórico de objeto ou de amigo)."""

    date: date
    recorded_at: datetime | None = None
    event_type: HistoryEventType
    title: str
    detail: str
    item_id: int
    item_code: str
    item_name: str
    loan_id: int | None = None
    contact_id: int | None = None
    contact_name: str | None = None  # "Contato Removido" após anonimização (RN04)


class ReminderOccurrence(BaseModel):
    """Lembrete calculado pela RN09 para uma data (real ou simulada)."""

    date: date
    time: time
    reminder_type: ReminderType
    title: str
    overdue_day: int | None = Field(default=None, description="Dia de atraso (1–7) para lembretes de Atraso.")
    loan_id: int
    due_date: date
    item_id: int
    item_name: str
    contact_name: str


class RemindersResponse(BaseModel):
    reference_date: date
    reminders_enabled: bool
    notice: str | None = None
    today: list[ReminderOccurrence]
    upcoming: list[ReminderOccurrence] = Field(description="Próximos 7 dias após a data de referência.")


class ReminderSettings(BaseModel):
    reminders_enabled: bool
