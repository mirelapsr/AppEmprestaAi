"""Regras de negócio de Objetos: RN01, RN02, RN03, RN14, RN17."""

from datetime import date

from sqlalchemy import exists, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.dates import fmt, local_datetime
from app.core.errors import BusinessError, ValidationRuleError
from app.core.uploads import delete_local_photo, is_local_photo, save_item_photo
from app.models import HistoryAdjustment, Item, Loan, User
from app.schemas.history import AdjustmentRead
from app.schemas.items import ItemCardEntry, ItemCreate, ItemDetail, ItemRead, ItemRecover, ItemUpdate
from app.services.common import commit, get_owned, has_any_loan, has_open_loan, like_pattern
from app.services.loans import effective_status


def list_items(
    db: Session,
    user: User,
    *,
    status: str | None = None,
    category: str | None = None,
    search: str | None = None,
    loanable: bool | None = None,
) -> list[ItemRead]:
    stmt = select(Item).where(Item.user_id == user.id)
    if status:
        stmt = stmt.where(Item.status == status)
    if category:
        stmt = stmt.where(Item.category == category)
    if loanable is True:  # RN01: opções para um novo empréstimo
        stmt = stmt.where(Item.status == "Disponível", Item.conservation_state != "Inutilizado")
    if search and search.strip():
        pattern = like_pattern(search)
        stmt = stmt.where(
            or_(
                Item.name.ilike(pattern, escape="\\"),
                Item.code.ilike(pattern, escape="\\"),
                Item.description.ilike(pattern, escape="\\"),
            )
        )
    items = db.scalars(stmt.order_by(Item.code)).all()
    return [ItemRead.model_validate(item) for item in items]


def get_item_detail(db: Session, user: User, item_id: int, reference_date: date) -> ItemDetail:
    """Objeto + cartão de biblioteca (todas as saídas, da mais antiga à mais recente)."""
    item = db.scalar(
        select(Item)
        .where(Item.id == item_id, Item.user_id == user.id)
        .options(
            selectinload(Item.loans).selectinload(Loan.contact),
            selectinload(Item.adjustments),
        )
        .execution_options(populate_existing=True)
    )
    if item is None:
        get_owned(db, Item, item_id, user.id)  # 404 padronizado

    card = [
        ItemCardEntry(
            loan_id=loan.id,
            contact_id=loan.contact_id,
            contact_name=loan.contact.name,
            loan_date=loan.loan_date,
            due_date=loan.due_date,
            return_date=loan.return_date,
            return_condition=loan.return_condition,
            lost_date=loan.lost_date,
            status=loan.status,
            effective_status=effective_status(loan, reference_date),
            renewals_count=loan.renewals_count,
            description=loan.description,
        )
        for loan in item.loans
    ]
    return ItemDetail(
        **ItemRead.model_validate(item).model_dump(),
        reference_date=reference_date,
        loans=card,
        adjustments=[AdjustmentRead.model_validate(a) for a in item.adjustments],
    )


def _apply_fields(item: Item, data: ItemCreate | ItemUpdate) -> None:
    # Um caminho /uploads/... só é aceito se já for a foto deste objeto: arquivos
    # novos entram apenas pelo upload (impede apontar para a foto de outro objeto).
    if is_local_photo(data.photo_url) and data.photo_url != item.photo_url:
        raise ValidationRuleError("Envie a foto pelo campo de arquivo.")
    item.name = data.name
    item.category = data.category
    item.description = data.description
    item.photo_url = data.photo_url
    item.conservation_state = data.conservation_state
    item.is_set = data.is_set
    item.set_size = data.set_size if data.is_set else None


def create_item(db: Session, user: User, data: ItemCreate) -> ItemRead:
    item = Item(user_id=user.id, status="Disponível")  # código gerado pelo banco
    _apply_fields(item, data)
    db.add(item)
    commit(db)
    db.refresh(item)
    return ItemRead.model_validate(item)


def update_item(db: Session, user: User, item_id: int, data: ItemUpdate) -> ItemRead:
    item = get_owned(db, Item, item_id, user.id, for_update=True)

    if item.is_set != data.is_set and item.status == "Emprestado":
        raise BusinessError(
            "Não é possível alterar se o objeto é um conjunto enquanto ele está emprestado.", rule="RN02"
        )
    # A mudança de categoria é permitida; o prazo dos empréstimos em andamento
    # não é recalculado (caso de borda da RN05). Alterar a conservação libera um
    # objeto Inutilizado para novos empréstimos (RN14).
    old_photo = item.photo_url
    _apply_fields(item, data)
    commit(db)
    if old_photo != data.photo_url:
        delete_local_photo(old_photo)  # trocou por URL ou removeu: apaga o arquivo antigo
    db.refresh(item)
    return ItemRead.model_validate(item)


def set_item_photo(db: Session, user: User, item_id: int, stream, content_type: str | None) -> ItemRead:
    """Grava a imagem enviada e a associa ao objeto (substitui a foto anterior)."""
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    new_photo = save_item_photo(stream, content_type)
    old_photo = item.photo_url
    item.photo_url = new_photo
    try:
        commit(db)
    except Exception:
        delete_local_photo(new_photo)  # não deixa arquivo órfão se o banco recusar
        raise
    delete_local_photo(old_photo)
    db.refresh(item)
    return ItemRead.model_validate(item)


def remove_item_photo(db: Session, user: User, item_id: int) -> ItemRead:
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    old_photo = item.photo_url
    if old_photo is not None:
        item.photo_url = None
        commit(db)
        delete_local_photo(old_photo)
    db.refresh(item)
    return ItemRead.model_validate(item)


def archive_item(db: Session, user: User, item_id: int) -> ItemRead:
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    if item.status == "Arquivado":
        return ItemRead.model_validate(item)
    if has_open_loan(db, item_id=item.id):
        raise BusinessError(
            "Este objeto possui um empréstimo em andamento e não pode ser arquivado.", rule="RN03"
        )
    if item.status != "Disponível":
        raise BusinessError(
            f"Somente objetos Disponíveis podem ser arquivados (situação: {item.status}).", rule="RN03"
        )
    item.status = "Arquivado"
    commit(db)
    db.refresh(item)
    return ItemRead.model_validate(item)


def unarchive_item(db: Session, user: User, item_id: int) -> ItemRead:
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    if item.status != "Arquivado":
        raise BusinessError(f"O objeto não está arquivado (situação: {item.status}).", rule="RN03")
    item.status = "Disponível"
    commit(db)
    db.refresh(item)
    return ItemRead.model_validate(item)


def recover_item(db: Session, user: User, item_id: int, data: ItemRecover, reference_date: date) -> ItemDetail:
    """RN17: ajuste de Recuperação. O empréstimo original permanece Perdido."""
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    if item.status != "Perdido":
        raise BusinessError(
            f"Somente objetos Perdidos podem ser recuperados (situação: {item.status}).", rule="RN17"
        )

    lost_loan = db.scalar(
        select(Loan)
        .where(Loan.item_id == item.id, Loan.status == "Perdido")
        .order_by(Loan.lost_date.desc(), Loan.id.desc())
        .limit(1)
    )
    if lost_loan is not None and lost_loan.lost_date and reference_date < lost_loan.lost_date:
        raise ValidationRuleError(
            f"A recuperação não pode ser anterior à data da perda ({fmt(lost_loan.lost_date)}).", rule="RN17"
        )

    db.add(
        HistoryAdjustment(
            user_id=user.id,
            item_id=item.id,
            loan_id=lost_loan.id if lost_loan else None,
            adjustment_type="Recuperação",
            description=data.description,
            recovered_conservation_state=data.conservation_state,
            recorded_at=local_datetime(reference_date),
        )
    )
    db.flush()  # trigger: objeto → Disponível com a conservação informada

    item.status = "Disponível"
    item.conservation_state = data.conservation_state
    commit(db)
    return get_item_detail(db, user, item.id, reference_date)


def delete_item(db: Session, user: User, item_id: int) -> None:
    item = get_owned(db, Item, item_id, user.id, for_update=True)
    if has_open_loan(db, item_id=item.id):
        raise BusinessError(
            "Este objeto possui um empréstimo em andamento e não pode ser excluído nem arquivado.", rule="RN03"
        )
    has_adjustments = db.scalar(select(exists().where(HistoryAdjustment.item_id == item.id)))
    if has_any_loan(db, item_id=item.id) or has_adjustments:
        raise BusinessError(
            "Objeto possui histórico e não pode ser excluído. Deseja arquivá-lo?",
            rule="RN03",
            action="archive",
        )
    photo = item.photo_url
    db.delete(item)
    commit(db)
    delete_local_photo(photo)
