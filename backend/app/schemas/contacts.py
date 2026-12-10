"""Schemas do Amigo (contato)."""

from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.validators import normalize_cpf, normalize_email, normalize_phone, require_text


class ContactBase(BaseModel):
    name: str = Field(max_length=120, examples=["Carlos Silva"])
    # Aceita com ou sem máscara; é persistido apenas com dígitos.
    phone: str = Field(max_length=30, examples=["(11) 98765-4321"])
    email: EmailStr | None = Field(default=None, examples=["carlos.silva@example.com"])
    cpf: str | None = Field(default=None, max_length=20, examples=["529.982.247-25"])

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value) -> str:
        return require_text(value, "Informe o nome do amigo (mínimo de 2 caracteres).", min_length=2)

    @field_validator("phone", mode="before")
    @classmethod
    def validate_phone(cls, value) -> str:
        return normalize_phone(value)

    @field_validator("email", mode="before")
    @classmethod
    def blank_email_is_none(cls, value):
        return normalize_email(value) if isinstance(value, str) else value

    @field_validator("cpf", mode="before")
    @classmethod
    def validate_cpf(cls, value):
        return normalize_cpf(value)


class ContactCreate(ContactBase):
    pass


class ContactUpdate(ContactBase):
    pass


class ContactRead(BaseModel):
    id: int
    name: str  # "Contato Removido" após anonimização (RN04)
    phone: str | None = Field(description="Somente dígitos (10 ou 11).")
    email: str | None
    cpf: str | None = Field(description="Somente dígitos (11).")
    archived: bool
    anonymized: bool
    anonymized_at: datetime | None
    selectable: bool = Field(description="Pode ser escolhido em novos empréstimos (RN03/RN04).")
    loans_count: int = Field(description="Total de empréstimos com este amigo.")
    valid_loans_count: int = Field(description="Empréstimos devolvidos (Encerrados).")
    open_loans_count: int = Field(description="Empréstimos Ativos ou Atrasados.")
    lost_loans_count: int
    friendship_level: int = Field(ge=1, le=4, description="Nível de amizade em estrelas (1–4).")
    created_at: datetime
