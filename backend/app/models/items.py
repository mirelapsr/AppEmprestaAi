"""Modelo ORM da tabela `items` (entidade Objeto)."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, DateTime, FetchedValue, ForeignKey, Identity, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.domain import CONSERVATION_STARS

if TYPE_CHECKING:
    from app.models.history import HistoryAdjustment
    from app.models.loans import Loan


class Item(Base):
    __tablename__ = "items"
    # Busca de volta (RETURNING) os valores gerados pelo banco: código, defaults.
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    # Gerado pelo trigger items_assign_code ('0001', '0002', ... por Dono).
    code: Mapped[str] = mapped_column(Text, server_default=FetchedValue())
    name: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    is_set: Mapped[bool] = mapped_column(Boolean, server_default=FetchedValue())   # RN02
    set_size: Mapped[int | None] = mapped_column(Integer)
    description: Mapped[str | None] = mapped_column(Text)
    photo_url: Mapped[str | None] = mapped_column(Text)
    conservation_state: Mapped[str] = mapped_column(Text, server_default=FetchedValue())
    status: Mapped[str] = mapped_column(Text, server_default=FetchedValue())
    last_damage_alert: Mapped[str | None] = mapped_column(Text)                     # RN14
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    loans: Mapped[list[Loan]] = relationship(
        back_populates="item", order_by="(Loan.loan_date, Loan.id)", passive_deletes="all"
    )
    adjustments: Mapped[list[HistoryAdjustment]] = relationship(
        back_populates="item", order_by="HistoryAdjustment.recorded_at", passive_deletes="all"
    )

    @property
    def can_be_loaned(self) -> bool:
        """RN01: elegível para novo empréstimo."""
        return self.status == "Disponível" and self.conservation_state != "Inutilizado"

    @property
    def conservation_stars(self) -> int:
        return CONSERVATION_STARS.get(self.conservation_state, 1)
