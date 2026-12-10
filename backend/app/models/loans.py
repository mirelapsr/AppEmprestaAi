"""Modelo ORM da tabela `loans` (entidade Empréstimo)."""

from __future__ import annotations

from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Date, DateTime, FetchedValue, ForeignKey, Identity, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.contacts import Contact
    from app.models.history import HistoryAdjustment, LoanRenewal, Reminder
    from app.models.items import Item


class Loan(Base):
    __tablename__ = "loans"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    # No banco as FKs são compostas (item_id, user_id) / (contact_id, user_id) com RESTRICT.
    item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id", ondelete="RESTRICT"))
    contact_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("contacts.id", ondelete="RESTRICT"))
    description: Mapped[str | None] = mapped_column(Text)
    loan_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date] = mapped_column(Date)
    return_date: Mapped[date | None] = mapped_column(Date)
    return_condition: Mapped[str | None] = mapped_column(Text)
    lost_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, server_default=FetchedValue())
    renewals_count: Mapped[int] = mapped_column(Integer, server_default=FetchedValue())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    item: Mapped[Item] = relationship(back_populates="loans")
    contact: Mapped[Contact] = relationship(back_populates="loans")
    renewals: Mapped[list[LoanRenewal]] = relationship(
        back_populates="loan", order_by="LoanRenewal.renewed_at", passive_deletes="all"
    )
    adjustments: Mapped[list[HistoryAdjustment]] = relationship(
        back_populates="loan", order_by="HistoryAdjustment.recorded_at", passive_deletes="all"
    )
    reminders: Mapped[list[Reminder]] = relationship(
        back_populates="loan", order_by="Reminder.scheduled_for", passive_deletes="all"
    )

    @property
    def is_open(self) -> bool:
        return self.status in ("Ativo", "Atrasado")
