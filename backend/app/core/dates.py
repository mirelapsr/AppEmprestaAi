"""Calendário oficial do negócio: America/Sao_Paulo (RN06, RN08).

Todas as regras de prazo usam a *data de referência*: a data atual em Brasília
ou, quando informada, a data simulada (`simulated_date`) enviada pelo frontend.
"""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from app.core.config import settings

BUSINESS_TZ = ZoneInfo(settings.TZ)

DEADLINE_TIME = time(23, 59, 59)  # RN06: o prazo vence às 23:59:59 do dia
PREVENTION_TIME = time(9, 0)      # RN09
DUE_TIME = time(9, 0)             # RN09
OVERDUE_TIME = time(10, 0)        # RN09


def now_local() -> datetime:
    return datetime.now(BUSINESS_TZ)


def today_local() -> date:
    return now_local().date()


def resolve_reference_date(simulated_date: date | None = None) -> date:
    return simulated_date or today_local()


def local_datetime(day: date, at: time | None = None) -> datetime:
    """Instante em Brasília para `day`. Sem hora, usa o horário atual
    (mantém a ordem dos registros feitos no mesmo dia simulado)."""
    at = at or now_local().time().replace(microsecond=0)
    return datetime.combine(day, at, tzinfo=BUSINESS_TZ)


def local_date(moment: datetime) -> date:
    return moment.astimezone(BUSINESS_TZ).date()


def deadline_at(due_date: date) -> datetime:
    return datetime.combine(due_date, DEADLINE_TIME, tzinfo=BUSINESS_TZ)


def fmt(day: date) -> str:
    return day.strftime("%d/%m/%Y")
