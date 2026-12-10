"""Linha do tempo consolidada (objeto ou amigo) e lembretes calculados (RN09)."""

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.dates import DUE_TIME, OVERDUE_TIME, PREVENTION_TIME, fmt, local_date
from app.core.domain import OPEN_LOAN_STATUSES, OVERDUE_REMINDER_DAYS
from app.models import Contact, HistoryAdjustment, Item, Loan, User
from app.schemas.history import HistoryEvent, ReminderOccurrence, RemindersResponse
from app.services.common import commit, get_owned

RETURN_EFFECTS = {
    "Sem Alteração": "objeto voltou a Disponível",
    "Dano Leve": "objeto voltou a Disponível com alerta de dano leve",
    "Dano Grave": "conservação alterada para Danificado",
    "Inutilizado": "conservação alterada para Inutilizado; fora de novos empréstimos até edição",
}


# ---------------------------------------------------------------------------
# Histórico
# ---------------------------------------------------------------------------

def build_history(
    db: Session,
    user: User,
    *,
    item_id: int | None = None,
    contact_id: int | None = None,
    newest_first: bool = True,
) -> list[HistoryEvent]:
    if item_id is not None:
        get_owned(db, Item, item_id, user.id)
    if contact_id is not None:
        get_owned(db, Contact, contact_id, user.id)

    loan_stmt = (
        select(Loan)
        .where(Loan.user_id == user.id)
        .options(selectinload(Loan.item), selectinload(Loan.contact), selectinload(Loan.renewals))
    )
    adj_stmt = (
        select(HistoryAdjustment)
        .where(HistoryAdjustment.user_id == user.id)
        .options(
            selectinload(HistoryAdjustment.item),
            selectinload(HistoryAdjustment.loan).selectinload(Loan.contact),
        )
    )
    if item_id is not None:
        loan_stmt = loan_stmt.where(Loan.item_id == item_id)
        adj_stmt = adj_stmt.where(HistoryAdjustment.item_id == item_id)
    if contact_id is not None:
        loan_stmt = loan_stmt.where(Loan.contact_id == contact_id)
        adj_stmt = adj_stmt.join(HistoryAdjustment.loan).where(Loan.contact_id == contact_id)

    events: list[HistoryEvent] = []

    for loan in db.scalars(loan_stmt).all():
        item, contact = loan.item, loan.contact
        base = dict(
            item_id=item.id,
            item_code=item.code,
            item_name=item.name,
            loan_id=loan.id,
            contact_id=contact.id,
            contact_name=contact.name,
        )
        original_due = loan.renewals[0].previous_due_date if loan.renewals else loan.due_date
        note = f" · obs.: {loan.description}" if loan.description else ""
        events.append(
            HistoryEvent(
                date=loan.loan_date,
                recorded_at=loan.created_at,
                event_type="Empréstimo",
                title="Empréstimo registrado",
                detail=f"{item.name} para {contact.name} · saída {fmt(loan.loan_date)} · prazo {fmt(original_due)}{note}",
                **base,
            )
        )
        for number, renewal in enumerate(loan.renewals, start=1):
            events.append(
                HistoryEvent(
                    date=local_date(renewal.renewed_at),
                    recorded_at=renewal.renewed_at,
                    event_type="Renovação",
                    title=f"Renovação {number} de 3",
                    detail=f"+{renewal.days_added} dia(s) · prazo {fmt(renewal.previous_due_date)} → {fmt(renewal.new_due_date)}",
                    **base,
                )
            )
        if loan.status == "Encerrado" and loan.return_date:
            events.append(
                HistoryEvent(
                    date=loan.return_date,
                    event_type="Devolução",
                    title=f"Devolução registrada · {loan.return_condition}",
                    detail=f"Estado de devolução: {loan.return_condition} — {RETURN_EFFECTS[loan.return_condition]}.",
                    **base,
                )
            )
        if loan.status == "Perdido" and loan.lost_date:
            events.append(
                HistoryEvent(
                    date=loan.lost_date,
                    event_type="Perda",
                    title="Declarado como Perdido",
                    detail=f"{item.name} não será devolvido por {contact.name}. Empréstimo finalizado como Perdido.",
                    **base,
                )
            )

    for adj in db.scalars(adj_stmt).all():
        contact = adj.loan.contact if adj.loan else None
        if adj.adjustment_type == "Devolução Parcial":
            title, detail = "Devolução parcial", f"Saldo pendente: {adj.description}"
        else:
            title = "Objeto recuperado"
            detail = f"Estado de conservação informado: {adj.recovered_conservation_state}."
            if adj.description:
                detail += f" {adj.description}"
            detail += " O empréstimo original permanece Perdido."
        events.append(
            HistoryEvent(
                date=local_date(adj.recorded_at),
                recorded_at=adj.recorded_at,
                event_type=adj.adjustment_type,
                title=title,
                detail=detail,
                item_id=adj.item.id,
                item_code=adj.item.code,
                item_name=adj.item.name,
                loan_id=adj.loan_id,
                contact_id=contact.id if contact else None,
                contact_name=contact.name if contact else None,
            )
        )

    order = {"Empréstimo": 0, "Renovação": 1, "Devolução Parcial": 2, "Devolução": 3, "Perda": 3, "Recuperação": 4}
    events.sort(
        key=lambda e: (e.date, order[e.event_type], e.recorded_at.timestamp() if e.recorded_at else 0.0),
        reverse=newest_first,
    )
    return events


# ---------------------------------------------------------------------------
# Lembretes (RN09) — calculados para a data de referência/simulada
# ---------------------------------------------------------------------------

DISABLED_NOTICE = (
    "Os lembretes estão desativados. Reative-os para voltar a recebê-los; "
    "os indicadores de prazo continuam visíveis na lista de empréstimos."
)


def _occurrences_for(loan: Loan, day: date) -> list[ReminderOccurrence]:
    base = dict(
        date=day,
        loan_id=loan.id,
        due_date=loan.due_date,
        item_id=loan.item.id,
        item_name=loan.item.name,
        contact_name=loan.contact.name,
    )
    rows: list[ReminderOccurrence] = []
    if day == loan.due_date - timedelta(days=1):
        rows.append(ReminderOccurrence(time=PREVENTION_TIME, reminder_type="Prevencao",
                                       title="Lembrete de Prevenção · vence amanhã", **base))
    if day == loan.due_date:
        rows.append(ReminderOccurrence(time=DUE_TIME, reminder_type="Vencimento",
                                       title="Lembrete de Vencimento · vence hoje", **base))
    late = (day - loan.due_date).days
    if 1 <= late <= OVERDUE_REMINDER_DAYS:  # a partir do 8º dia os lembretes cessam
        rows.append(ReminderOccurrence(time=OVERDUE_TIME, reminder_type="Atraso", overdue_day=late,
                                       title=f"Lembrete de Atraso · dia {late}", **base))
    return rows


def compute_reminders(db: Session, user: User, reference_date: date) -> RemindersResponse:
    if not user.reminders_enabled:
        return RemindersResponse(
            reference_date=reference_date, reminders_enabled=False, notice=DISABLED_NOTICE, today=[], upcoming=[]
        )

    horizon = reference_date + timedelta(days=7)
    loans = db.scalars(
        select(Loan)
        .where(
            Loan.user_id == user.id,
            Loan.status.in_(OPEN_LOAN_STATUSES),  # encerrados/perdidos não geram lembretes
            Loan.loan_date <= horizon,
            # Janela possível de lembretes: véspera do prazo até o 7º dia de atraso.
            Loan.due_date >= reference_date - timedelta(days=OVERDUE_REMINDER_DAYS),
            Loan.due_date <= horizon + timedelta(days=1),
        )
        .options(selectinload(Loan.item), selectinload(Loan.contact))
        .order_by(Loan.due_date, Loan.id)
    ).all()

    today: list[ReminderOccurrence] = []
    upcoming: list[ReminderOccurrence] = []
    for loan in loans:
        if loan.loan_date <= reference_date:
            today.extend(_occurrences_for(loan, reference_date))
        for offset in range(1, 8):
            day = reference_date + timedelta(days=offset)
            if loan.loan_date <= day:
                upcoming.extend(_occurrences_for(loan, day))

    today.sort(key=lambda r: (r.time, r.due_date))
    upcoming.sort(key=lambda r: (r.date, r.time, r.due_date))
    return RemindersResponse(reference_date=reference_date, reminders_enabled=True, today=today, upcoming=upcoming)


def set_reminders_enabled(db: Session, user: User, enabled: bool) -> bool:
    user.reminders_enabled = enabled
    commit(db)
    return enabled
