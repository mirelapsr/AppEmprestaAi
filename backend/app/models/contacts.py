"""Modelo ORM da tabela `contacts` (entidade Amigo)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, DateTime, FetchedValue, ForeignKey, Identity, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.loans import Loan


class Contact(Base):
    __tablename__ = "contacts"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    # Normalizados pela API: telefone e CPF só com dígitos, e-mail em minúsculas.
    # Únicos por Dono (ux_contacts_user_phone / _email / _cpf no schema.sql).
    phone: Mapped[str | None] = mapped_column(Text)                 # NULL somente após anonimização
    email: Mapped[str | None] = mapped_column(Text)
    cpf: Mapped[str | None] = mapped_column(Text)                   # opcional
    archived: Mapped[bool] = mapped_column(Boolean, server_default=FetchedValue())   # RN03
    anonymized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # RN04
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    loans: Mapped[list[Loan]] = relationship(back_populates="contact", passive_deletes="all")

    @property
    def is_anonymized(self) -> bool:
        return self.anonymized_at is not None

    @property
    def is_selectable(self) -> bool:
        """RN03/RN04: pode ser escolhido em novos empréstimos."""
        return not self.archived and not self.is_anonymized
