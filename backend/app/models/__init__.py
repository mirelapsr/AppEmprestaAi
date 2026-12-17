"""Importa todos os modelos para que o registry do SQLAlchemy resolva os relacionamentos."""

from app.models.contacts import Contact
from app.models.history import HistoryAdjustment, LoanRenewal, Reminder
from app.models.items import Item, ItemPhoto
from app.models.loans import Loan
from app.models.user import User

__all__ = ["Contact", "HistoryAdjustment", "Item", "ItemPhoto", "Loan", "LoanRenewal", "Reminder", "User"]
