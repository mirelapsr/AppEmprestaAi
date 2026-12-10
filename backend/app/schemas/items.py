"""Schemas do Objeto (inventário) e do cartão de biblioteca."""

from datetime import date, datetime

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)

from app.core.domain import Category, ConservationState, ItemStatus, LoanStatus, ReturnCondition
from app.core.uploads import is_local_photo
from app.core.validators import require_text
from app.schemas.history import AdjustmentRead

_HTTP_URL = TypeAdapter(HttpUrl)


class ItemBase(BaseModel):
    name: str = Field(max_length=120, examples=["Furadeira de Impacto 500W"])
    category: Category
    description: str | None = Field(default=None, max_length=1000)
    # URL externa (http/https) ou caminho de uma foto já enviada pelo upload
    # (/uploads/items/<uuid>.<ext>). Arquivos novos entram só por PUT /items/{id}/photo.
    photo_url: str | None = Field(default=None, max_length=2048)
    conservation_state: ConservationState = "Bom"
    # RN02: conjuntos (ex.: coleção de 7 livros) são uma única unidade de cadastro.
    is_set: bool = False
    set_size: int | None = Field(default=None, ge=2, le=1000)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value) -> str:
        return require_text(value, "Informe o nome do objeto (mínimo de 2 caracteres).", min_length=2)

    @field_validator("photo_url", mode="before")
    @classmethod
    def validate_photo_url(cls, value):
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Endereço de imagem inválido.")
        value = value.strip()
        if not value:
            return None
        if is_local_photo(value):
            return value
        try:
            url = _HTTP_URL.validate_python(value)
        except ValidationError:
            raise ValueError("Use um endereço de imagem começando com http:// ou https://.") from None
        return str(url)

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @model_validator(mode="after")
    def set_size_only_for_sets(self):
        if not self.is_set and self.set_size is not None:
            raise ValueError("Quantidade de peças só se aplica a objetos do tipo conjunto (RN02).")
        return self


class ItemCreate(ItemBase):
    pass


class ItemUpdate(ItemBase):
    """Edição completa (PUT). A situação muda apenas pelas ações próprias
    (empréstimo, arquivar, recuperar). Editar a conservação libera um objeto
    Inutilizado para novos empréstimos (RN14)."""


class ItemRecover(BaseModel):
    """RN17: recuperação de objeto Perdido."""

    conservation_state: ConservationState = Field(description="Estado de conservação atual do objeto.")
    description: str | None = Field(default=None, max_length=1000)


class ItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    category: Category
    description: str | None
    photo_url: str | None
    conservation_state: ConservationState
    conservation_stars: int = Field(ge=1, le=5)
    status: ItemStatus
    is_set: bool
    set_size: int | None
    last_damage_alert: str | None
    can_be_loaned: bool
    created_at: datetime


class ItemCardEntry(BaseModel):
    """Linha do cartão de biblioteca: uma saída do objeto."""

    loan_id: int
    contact_id: int
    contact_name: str
    loan_date: date
    due_date: date
    return_date: date | None
    return_condition: ReturnCondition | None
    lost_date: date | None
    status: LoanStatus
    effective_status: LoanStatus
    renewals_count: int
    description: str | None


class ItemDetail(ItemRead):
    """Objeto com o histórico consolidado (cartão de biblioteca), do mais antigo ao mais recente."""

    reference_date: date
    loans: list[ItemCardEntry]
    adjustments: list[AdjustmentRead]
