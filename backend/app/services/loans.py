"""Regras de negócio de Empréstimos: RN01–RN03, RN05–RN08, RN10–RN16.

Defesa em profundidade: este serviço valida cada regra e devolve mensagens
claras ao Dono; os triggers de database/schema.sql repetem as validações e
aplicam os mesmos efeitos dentro da transação. Por isso, após gravar o
empréstimo, o serviço faz `flush()` (os triggers rodam) e só então aplica
explicitamente os efeitos no objeto — operações idempotentes.
"""

from datetime import date, timedelta

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.core.dates import deadline_at, fmt, local_datetime
from app.core.domain import (
    DEFAULT_LOAN_DAYS,
    LOSS_SUGGESTION_DAYS,
    MAX_LOAN_DAYS,
    MAX_RENEWALS,
    MIN_LOAN_DAYS,
    OPEN_LOAN_STATUSES,
)
from app.core.errors import BusinessError, ValidationRuleError
from app.models import Contact, HistoryAdjustment, Item, Loan, LoanRenewal, Reminder, User
from app.schemas.history import AdjustmentRead, RenewalRead
from app.schemas.loans import (
    LoanContactSummary,
    LoanCreate,
    LoanItemSummary,
    LoanPartialReturn,
    LoanRead,
    LoanRenew,
    LoanReturn,
)
from app.services.common import commit, get_owned, like_pattern

LOAN_LOAD_OPTIONS = (
    selectinload(Loan.item),
    selectinload(Loan.contact),
    selectinload(Loan.renewals),
    selectinload(Loan.adjustments),
)


# ---------------------------------------------------------------------------
# Situação calculada (RN08, RN16)
# ---------------------------------------------------------------------------

def effective_status(loan: Loan, reference_date: date) -> str:
    """RN08: Atrasado a partir de 00:00 do dia seguinte ao prazo, sem tolerância."""
    if loan.status in OPEN_LOAN_STATUSES:
        return "Atrasado" if reference_date > loan.due_date else "Ativo"
    return loan.status


def days_overdue(loan: Loan, reference_date: date) -> int:
    if loan.status in OPEN_LOAN_STATUSES and reference_date > loan.due_date:
        return (reference_date - loan.due_date).days
    return 0


def suggest_mark_lost(loan: Loan, reference_date: date) -> bool:
    """RN16: sugestão (apenas alerta) a partir do 31º dia de atraso."""
    return days_overdue(loan, reference_date) > LOSS_SUGGESTION_DAYS


def contact_display_name(contact: Contact) -> str:
    return contact.name  # já é "Contato Removido" após a anonimização (RN04)


def to_loan_read(loan: Loan, reference_date: date) -> LoanRead:
    item, contact = loan.item, loan.contact
    return LoanRead(
        id=loan.id,
        item=LoanItemSummary(
            id=item.id,
            code=item.code,
            name=item.name,
            category=item.category,
            is_set=item.is_set,
            conservation_state=item.conservation_state,
            status=item.status,
            last_damage_alert=item.last_damage_alert,
        ),
        contact=LoanContactSummary(
            id=contact.id,
            name=contact_display_name(contact),
            anonymized=contact.is_anonymized,
            archived=contact.archived,
        ),
        description=loan.description,
        loan_date=loan.loan_date,
        due_date=loan.due_date,
        due_at=deadline_at(loan.due_date),
        max_due_date=loan.loan_date + timedelta(days=MAX_LOAN_DAYS),
        return_date=loan.return_date,
        return_condition=loan.return_condition,
        lost_date=loan.lost_date,
        status=loan.status,
        effective_status=effective_status(loan, reference_date),
        reference_date=reference_date,
        days_overdue=days_overdue(loan, reference_date),
        suggest_mark_lost=suggest_mark_lost(loan, reference_date),
        renewals_count=loan.renewals_count,
        renewals_left=max(0, MAX_RENEWALS - loan.renewals_count),
        renewals=[RenewalRead.model_validate(r) for r in loan.renewals],
        adjustments=[AdjustmentRead.model_validate(a) for a in loan.adjustments],
        created_at=loan.created_at,
    )


# ---------------------------------------------------------------------------
# Consultas
# ---------------------------------------------------------------------------

def list_loans(
    db: Session,
    user: User,
    reference_date: date,
    *,
    status: str | None = None,
    search: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[LoanRead]:
    stmt = (
        select(Loan)
        .join(Loan.item)
        .join(Loan.contact)
        .where(Loan.user_id == user.id)
        .options(*LOAN_LOAD_OPTIONS)
    )

    # Filtro pela situação na data de referência (RN08), não apenas a gravada.
    if status == "Atrasado":
        stmt = stmt.where(Loan.status.in_(OPEN_LOAN_STATUSES), Loan.due_date < reference_date)
    elif status == "Ativo":
        stmt = stmt.where(Loan.status.in_(OPEN_LOAN_STATUSES), Loan.due_date >= reference_date)
    elif status:
        stmt = stmt.where(Loan.status == status)

    if search and search.strip():
        pattern = like_pattern(search)
        stmt = stmt.where(
            or_(
                Item.name.ilike(pattern, escape="\\"),
                Item.code.ilike(pattern, escape="\\"),
                Contact.name.ilike(pattern, escape="\\"),
                Loan.description.ilike(pattern, escape="\\"),
            )
        )

    if status == "Atrasado":
        stmt = stmt.order_by(Loan.due_date.asc(), Loan.id.asc())  # mais atrasados primeiro
    else:
        # Ordem cronológica: do mais antigo para o mais novo. O id desempata
        # saídas do mesmo dia, então o recém-criado fica no final da lista.
        stmt = stmt.order_by(Loan.loan_date.asc(), Loan.id.asc())

    loans = db.scalars(stmt.limit(limit).offset(offset)).all()
    return [to_loan_read(loan, reference_date) for loan in loans]


def load_loan(db: Session, user: User, loan_id: int) -> Loan:
    loan = db.scalar(
        select(Loan)
        .where(Loan.id == loan_id, Loan.user_id == user.id)
        .options(*LOAN_LOAD_OPTIONS)
        .execution_options(populate_existing=True)
    )
    if loan is None:
        get_owned(db, Loan, loan_id, user.id)  # levanta 404 padronizado
    return loan


def get_loan(db: Session, user: User, loan_id: int, reference_date: date) -> LoanRead:
    return to_loan_read(load_loan(db, user, loan_id), reference_date)


# ---------------------------------------------------------------------------
# Datas dos registros: passado e hoje valem; futuro não; nada antes da saída
# ---------------------------------------------------------------------------

def _ensure_not_future(day: date, reference_date: date, what: str, *, rule: str | None = None) -> None:
    if day > reference_date:
        raise ValidationRuleError(
            f"A data {what} não pode ser futura (hoje é {fmt(reference_date)}).", rule=rule
        )


def _ensure_within_loan(loan: Loan, day: date, reference_date: date, what: str, *, rule: str) -> None:
    """Devolução/perda: entre a data do empréstimo e hoje (inclusive)."""
    _ensure_not_future(day, reference_date, f"da {what}", rule=rule)
    if day < loan.loan_date:
        raise ValidationRuleError(
            f"A data da {what} não pode ser anterior à data do empréstimo ({fmt(loan.loan_date)}).", rule=rule
        )


# ---------------------------------------------------------------------------
# Criação (RN01, RN02, RN03, RN05, RN06, RN07)
# ---------------------------------------------------------------------------

def create_loan(db: Session, user: User, data: LoanCreate, reference_date: date) -> LoanRead:
    # Bloqueia a linha do objeto: dois empréstimos simultâneos do mesmo objeto (RN01).
    item = get_owned(db, Item, data.item_id, user.id, for_update=True)
    contact = get_owned(db, Contact, data.contact_id, user.id)

    # RN01 — objeto Disponível e não Inutilizado. (RN02: conjunto é uma unidade só.)
    if item.status == "Emprestado":
        raise BusinessError("Este objeto já está em um empréstimo ativo.", rule="RN01")
    if item.status != "Disponível":
        raise BusinessError(
            f"Este objeto não está disponível para empréstimo (situação: {item.status}).", rule="RN01"
        )
    if item.conservation_state == "Inutilizado":
        raise BusinessError(
            "Este objeto está Inutilizado e não pode ser emprestado. "
            "Edite o estado de conservação do objeto para liberá-lo.",
            rule="RN01",
            action="edit_item",
        )

    # RN03 / RN04 — amigo ativo.
    if contact.is_anonymized:
        raise BusinessError("Os dados deste contato foram removidos (LGPD) e ele não pode receber empréstimos.", rule="RN04")
    if contact.archived:
        raise BusinessError("Este amigo está arquivado e não pode receber novos empréstimos.", rule="RN03")

    # Datas passadas são aceitas (histórico real); futuras, não.
    loan_date = data.loan_date or reference_date
    _ensure_not_future(loan_date, reference_date, "do empréstimo")

    # RN05 — prazo padrão por categoria, sobrescrevível na criação.
    if data.due_date is not None:
        due_date = data.due_date
    else:
        days = data.days if data.days is not None else DEFAULT_LOAN_DAYS[item.category]
        due_date = loan_date + timedelta(days=days)

    # RN07 — mínimo 1 dia, máximo 365 dias desde a saída.
    if due_date < loan_date + timedelta(days=MIN_LOAN_DAYS):
        raise ValidationRuleError("O prazo mínimo de um empréstimo é de 1 dia após a data de saída.", rule="RN07")
    max_due = loan_date + timedelta(days=MAX_LOAN_DAYS)
    if due_date > max_due:
        raise ValidationRuleError(
            f"O prazo máximo é de 365 dias após a saída (até {fmt(max_due)}).", rule="RN07"
        )

    loan = Loan(
        user_id=user.id,
        item_id=item.id,
        contact_id=contact.id,
        description=data.description,
        loan_date=loan_date,
        due_date=due_date,
        status="Ativo",
    )
    db.add(loan)
    db.flush()                  # triggers: objeto → Emprestado; lembretes RN09 agendados
    item.status = "Emprestado"  # efeito explícito (idempotente)
    commit(db)
    return get_loan(db, user, loan.id, reference_date)


# ---------------------------------------------------------------------------
# Renovação (RN07, RN10, RN11, RN12)
# ---------------------------------------------------------------------------

def renew_loan(db: Session, user: User, loan_id: int, data: LoanRenew, reference_date: date) -> LoanRead:
    # RN10: get_owned garante que apenas o Dono do empréstimo renova.
    loan = get_owned(db, Loan, loan_id, user.id, for_update=True)

    if loan.status not in OPEN_LOAN_STATUSES:
        raise BusinessError(
            f"Somente empréstimos Ativos ou Atrasados podem ser renovados (situação: {loan.status}).", rule="RN12"
        )
    if loan.renewals_count >= MAX_RENEWALS:
        raise BusinessError("Este empréstimo já atingiu o limite de 3 renovações.", rule="RN11")

    # RN12: nova data = MAX(prazo atual, data de referência + dias adicionados).
    candidate = reference_date + timedelta(days=data.days_added)
    new_due_date = max(loan.due_date, candidate)
    if new_due_date <= loan.due_date:
        raise BusinessError(
            f"A renovação não amplia o prazo vigente ({fmt(loan.due_date)}). "
            "Nada foi registrado e o contador de renovações não foi consumido.",
            rule="RN12",
        )

    # RN07: prazo acumulado de no máximo 365 dias desde a saída.
    max_due = loan.loan_date + timedelta(days=MAX_LOAN_DAYS)
    if new_due_date > max_due:
        raise BusinessError(
            f"Renovação bloqueada: o prazo ultrapassaria 365 dias desde a saída. "
            f"Data limite permitida: {fmt(max_due)}.",
            rule="RN07",
        )

    db.add(
        LoanRenewal(
            loan_id=loan.id,
            user_id=user.id,
            days_added=data.days_added,
            previous_due_date=loan.due_date,
            new_due_date=new_due_date,
            renewed_at=local_datetime(reference_date),
        )
    )
    # Trigger: atualiza prazo e contador, devolve Atrasado → Ativo quando o novo
    # prazo está em dia e reprograma os lembretes pendentes (RN09).
    commit(db)
    return get_loan(db, user, loan.id, reference_date)


# ---------------------------------------------------------------------------
# Devolução total (RN13, RN14)
# ---------------------------------------------------------------------------

def _damage_alert(loan: Loan, return_date: date) -> str:
    return f"Dano leve registrado na devolução de {fmt(return_date)} (empréstimo #{loan.id})."


def return_loan(db: Session, user: User, loan_id: int, data: LoanReturn, reference_date: date) -> LoanRead:
    loan = get_owned(db, Loan, loan_id, user.id, for_update=True)
    if loan.status not in OPEN_LOAN_STATUSES:
        raise BusinessError(
            f"Este empréstimo já está {loan.status} e não pode receber devolução.", rule="RN13"
        )

    return_date = data.return_date or reference_date
    _ensure_within_loan(loan, return_date, reference_date, "devolução", rule="RN13")

    loan.status = "Encerrado"
    loan.return_date = return_date
    loan.return_condition = data.return_condition
    db.flush()  # trigger RN14 + cancelamento dos lembretes pendentes (RN09)

    # RN14 — efeitos no objeto (explícitos e idempotentes em relação ao trigger).
    item = loan.item
    item.status = "Disponível"
    if data.return_condition == "Dano Leve":
        item.last_damage_alert = _damage_alert(loan, return_date)  # alerta não bloqueante
    elif data.return_condition == "Dano Grave":
        item.conservation_state = "Danificado"
    elif data.return_condition == "Inutilizado":
        item.conservation_state = "Inutilizado"  # fora de novos empréstimos até edição manual (RN01)

    commit(db)
    return get_loan(db, user, loan.id, reference_date)


# ---------------------------------------------------------------------------
# Devolução parcial (RN02, RN15)
# ---------------------------------------------------------------------------

def partial_return(
    db: Session, user: User, loan_id: int, data: LoanPartialReturn, reference_date: date
) -> LoanRead:
    loan = get_owned(db, Loan, loan_id, user.id, for_update=True)
    if loan.status not in OPEN_LOAN_STATUSES:
        raise BusinessError(
            "Devolução parcial só pode ser registrada em empréstimos Ativos ou Atrasados.", rule="RN15"
        )
    if not loan.item.is_set:
        raise BusinessError(
            "Devolução parcial se aplica apenas a objetos do tipo conjunto. "
            "Para este objeto, registre a devolução total.",
            rule="RN15",
        )
    if reference_date < loan.loan_date:
        raise ValidationRuleError("A devolução parcial não pode ser anterior à data de saída.", rule="RN15")

    # O empréstimo segue Ativo/Atrasado e o objeto segue Emprestado; nada é dividido.
    db.add(
        HistoryAdjustment(
            user_id=user.id,
            item_id=loan.item_id,
            loan_id=loan.id,
            adjustment_type="Devolução Parcial",
            description=data.description,
            recorded_at=local_datetime(reference_date),
        )
    )
    commit(db)
    return get_loan(db, user, loan.id, reference_date)


# ---------------------------------------------------------------------------
# Declaração de perda (RN15, RN16)
# ---------------------------------------------------------------------------

def mark_lost(
    db: Session, user: User, loan_id: int, reference_date: date, lost_date: date | None = None
) -> LoanRead:
    loan = get_owned(db, Loan, loan_id, user.id, for_update=True)
    if loan.status not in OPEN_LOAN_STATUSES:
        raise BusinessError(
            f"Somente empréstimos Ativos ou Atrasados podem ser declarados como Perdidos (situação: {loan.status}).",
            rule="RN16",
        )
    lost_date = lost_date or reference_date
    _ensure_within_loan(loan, lost_date, reference_date, "perda", rule="RN16")

    # Manual, a qualquer momento — não exige os 30 dias de atraso da sugestão.
    loan.status = "Perdido"
    loan.lost_date = lost_date
    db.flush()  # trigger: objeto → Perdido; lembretes cancelados

    loan.item.status = "Perdido"
    db.execute(
        update(Reminder)
        .where(Reminder.loan_id == loan.id, Reminder.status == "Pendente")
        .values(status="Cancelado")
    )
    commit(db)
    return get_loan(db, user, loan.id, reference_date)

