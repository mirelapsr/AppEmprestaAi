"""Modelos ORM de histórico: renovações, ajustes (RN15/RN17) e lembretes (RN09)."""

from __future__ import annotations

from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Date, DateTime, FetchedValue, ForeignKey, Identity, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.items import Item
    from app.models.loans import Loan


class LoanRenewal(Base):
    __tablename__ = "loan_renewals"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    loan_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("loans.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    days_added: Mapped[int] = mapped_column(Integer)
    # Recalculados e conferidos pelo trigger renewals_before_insert (RN12).
    previous_due_date: Mapped[date] = mapped_column(Date)
    new_due_date: Mapped[date] = mapped_column(Date)
    renewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    loan: Mapped[Loan] = relationship(back_populates="renewals")


class HistoryAdjustment(Base):
    __tablename__ = "history_adjustments"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id", ondelete="RESTRICT"))
    loan_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("loans.id", ondelete="SET NULL"))
    adjustment_type: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    recovered_conservation_state: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    item: Mapped[Item] = relationship(back_populates="adjustments")
    loan: Mapped[Loan | None] = relationship(back_populates="adjustments")


class Reminder(Base):
    __tablename__ = "reminders"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    loan_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("loans.id", ondelete="CASCADE"))
    reminder_type: Mapped[str] = mapped_column(Text)
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(Text, server_default=FetchedValue())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=FetchedValue())

    loan: Mapped[Loan] = relationship(back_populates="reminders")
