"""Regras de negócio de Amigos: RN03 (arquivamento/exclusão) e RN04 (LGPD)."""

from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.domain import ANONYMIZED_CONTACT_NAME, OPEN_LOAN_STATUSES, friendship_level
from app.core.errors import BusinessError
from app.core.validators import only_digits
from app.models import Contact, Loan, User
from app.schemas.contacts import ContactCreate, ContactRead, ContactUpdate
from app.services.common import commit, get_owned, has_any_loan, has_open_loan, like_pattern


def _stats_subquery(user_id: int):
    """Contagens de empréstimos por amigo (uma única consulta agregada)."""
    return (
        select(
            Loan.contact_id.label("contact_id"),
            func.count().label("total"),
            func.count().filter(Loan.status == "Encerrado").label("valid"),
            func.count().filter(Loan.status.in_(OPEN_LOAN_STATUSES)).label("open"),
            func.count().filter(Loan.status == "Perdido").label("lost"),
        )
        .where(Loan.user_id == user_id)
        .group_by(Loan.contact_id)
        .subquery()
    )


def _to_read(contact: Contact, total: int, valid: int, open_: int, lost: int) -> ContactRead:
    return ContactRead(
        id=contact.id,
        name=contact.name,
        phone=contact.phone,
        email=contact.email,
        cpf=contact.cpf,
        archived=contact.archived,
        anonymized=contact.is_anonymized,
        anonymized_at=contact.anonymized_at,
        selectable=contact.is_selectable,
        loans_count=total,
        valid_loans_count=valid,
        open_loans_count=open_,
        lost_loans_count=lost,
        friendship_level=friendship_level(valid),
        created_at=contact.created_at,
    )


def _query(user_id: int):
    stats = _stats_subquery(user_id)
    stmt = (
        select(
            Contact,
            func.coalesce(stats.c.total, 0),
            func.coalesce(stats.c.valid, 0),
            func.coalesce(stats.c.open, 0),
            func.coalesce(stats.c.lost, 0),
        )
        .outerjoin(stats, stats.c.contact_id == Contact.id)
        .where(Contact.user_id == user_id)
    )
    return stmt


def list_contacts(
    db: Session,
    user: User,
    *,
    search: str | None = None,
    archived: bool | None = None,
    selectable: bool | None = None,
) -> list[ContactRead]:
    stmt = _query(user.id)
    if archived is not None:
        stmt = stmt.where(Contact.archived.is_(archived))
    if selectable is True:  # RN03/RN04: opções para um novo empréstimo
        stmt = stmt.where(Contact.archived.is_(False), Contact.anonymized_at.is_(None))
    if search and search.strip():
        pattern = like_pattern(search)
        conditions = [
            Contact.name.ilike(pattern, escape="\\"),
            Contact.email.ilike(pattern, escape="\\"),
        ]
        # Telefone e CPF são guardados só com dígitos: "(11) 9876" encontra "119876…".
        digits = only_digits(search)
        if digits:
            conditions += [Contact.phone.contains(digits), Contact.cpf.contains(digits)]
        stmt = stmt.where(or_(*conditions))
    # Anonimizados por último; demais em ordem alfabética.
    stmt = stmt.order_by(Contact.anonymized_at.is_not(None), func.lower(Contact.name), Contact.id)
    return [_to_read(*row) for row in db.execute(stmt).all()]


def get_contact(db: Session, user: User, contact_id: int) -> ContactRead:
    row = db.execute(
        _query(user.id).where(Contact.id == contact_id).execution_options(populate_existing=True)
    ).first()
    if row is None:
        get_owned(db, Contact, contact_id, user.id)  # 404 padronizado
    return _to_read(*row)


def _ensure_not_anonymized(contact: Contact) -> None:
    if contact.is_anonymized:
        raise BusinessError(
            "Os dados deste contato foram removidos (LGPD) e não podem mais ser alterados.", rule="RN04"
        )


def _ensure_unique(db: Session, user_id: int, data: ContactCreate | ContactUpdate, exclude_id: int | None = None) -> None:
    """Bloqueia e-mail, telefone ou CPF já usados por outro amigo do mesmo Dono
    (inclusive arquivados). Os valores já chegam normalizados pelo schema."""
    checks = [
        ("email", func.lower(Contact.email), data.email, "E-mail já cadastrado"),
        ("phone", Contact.phone, data.phone, "Telefone já cadastrado"),
        ("cpf", Contact.cpf, data.cpf, "CPF já cadastrado"),
    ]
    fields: dict[str, str] = {}
    for field, column, value, label in checks:
        if not value:
            continue
        stmt = select(Contact.name, Contact.archived).where(Contact.user_id == user_id, column == value)
        if exclude_id is not None:
            stmt = stmt.where(Contact.id != exclude_id)
        owner = db.execute(stmt.limit(1)).first()
        if owner:
            where = f"{owner.name} (arquivado)" if owner.archived else owner.name
            fields[field] = f"{label} para {where}."
    if fields:
        raise BusinessError(next(iter(fields.values())), fields=fields)


def create_contact(db: Session, user: User, data: ContactCreate) -> ContactRead:
    _ensure_unique(db, user.id, data)
    contact = Contact(user_id=user.id, name=data.name, phone=data.phone, email=data.email, cpf=data.cpf)
    db.add(contact)
    commit(db)
    return get_contact(db, user, contact.id)


def update_contact(db: Session, user: User, contact_id: int, data: ContactUpdate) -> ContactRead:
    contact = get_owned(db, Contact, contact_id, user.id, for_update=True)
    _ensure_not_anonymized(contact)
    _ensure_unique(db, user.id, data, exclude_id=contact.id)
    contact.name = data.name
    contact.phone = data.phone
    contact.email = data.email
    contact.cpf = data.cpf
    commit(db)
    return get_contact(db, user, contact.id)


def archive_contact(db: Session, user: User, contact_id: int) -> ContactRead:
    contact = get_owned(db, Contact, contact_id, user.id, for_update=True)
    if not contact.archived:
        if has_open_loan(db, contact_id=contact.id):
            raise BusinessError(
                "Este amigo possui empréstimos em andamento e não pode ser arquivado.", rule="RN03"
            )
        contact.archived = True
        commit(db)
    return get_contact(db, user, contact.id)


def unarchive_contact(db: Session, user: User, contact_id: int) -> ContactRead:
    contact = get_owned(db, Contact, contact_id, user.id, for_update=True)
    _ensure_not_anonymized(contact)  # anonimização é irreversível
    if contact.archived:
        contact.archived = False
        commit(db)
    return get_contact(db, user, contact.id)


def anonymize_contact(db: Session, user: User, contact_id: int) -> ContactRead:
    """RN04: apaga nome, telefone e e-mail; o histórico passa a exibir "Contato Removido"."""
    contact = get_owned(db, Contact, contact_id, user.id, for_update=True)
    _ensure_not_anonymized(contact)
    contact.name = ANONYMIZED_CONTACT_NAME
    contact.phone = None
    contact.email = None
    contact.cpf = None
    contact.archived = True  # não pode mais ser escolhido em novos empréstimos
    contact.anonymized_at = datetime.now(timezone.utc)
    commit(db)
    return get_contact(db, user, contact.id)


def delete_contact(db: Session, user: User, contact_id: int) -> None:
    contact = get_owned(db, Contact, contact_id, user.id, for_update=True)
    if has_open_loan(db, contact_id=contact.id):
        raise BusinessError(
            "Este amigo possui empréstimos em andamento e não pode ser excluído nem arquivado.", rule="RN03"
        )
    if has_any_loan(db, contact_id=contact.id):
        raise BusinessError(
            "Contato possui histórico e não pode ser excluído. Deseja arquivá-lo?",
            rule="RN03",
            action="archive",
        )
    db.delete(contact)
    commit(db)
