"""Rotas de Histórico e Lembretes."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession, RefDate
from app.schemas.history import HistoryEvent, ReminderSettings, RemindersResponse
from app.services import history as service

router = APIRouter(tags=["Histórico e lembretes"])


@router.get("/history", response_model=list[HistoryEvent], summary="Linha do tempo de objeto e/ou amigo")
def get_history(
    db: DbSession,
    user: CurrentUser,
    item_id: int | None = None,
    contact_id: int | None = None,
    order: Annotated[str, Query(pattern="^(asc|desc)$", description="desc: mais recentes primeiro.")] = "desc",
):
    return service.build_history(db, user, item_id=item_id, contact_id=contact_id, newest_first=order == "desc")


@router.get("/reminders", response_model=RemindersResponse, summary="Lembretes do dia e dos próximos 7 dias (RN09)")
def get_reminders(db: DbSession, user: CurrentUser, ref: RefDate):
    return service.compute_reminders(db, user, ref)


@router.patch("/reminders/settings", response_model=ReminderSettings, summary="Ativar/desativar lembretes")
def update_reminder_settings(data: ReminderSettings, db: DbSession, user: CurrentUser):
    return ReminderSettings(reminders_enabled=service.set_reminders_enabled(db, user, data.reminders_enabled))
