"""Vocabulário do domínio (espelha os CHECKs de database/schema.sql)."""

from typing import Literal

Category = Literal["Ferramentas", "Livros", "Eletrônicos", "Jogos", "Outros"]
ConservationState = Literal["Novo", "Bom", "Desgastado", "Danificado", "Inutilizado"]
ItemStatus = Literal["Disponível", "Emprestado", "Perdido", "Arquivado"]
LoanStatus = Literal["Ativo", "Atrasado", "Encerrado", "Perdido"]
ReturnCondition = Literal["Sem Alteração", "Dano Leve", "Dano Grave", "Inutilizado"]
AdjustmentType = Literal["Devolução Parcial", "Recuperação"]
ReminderType = Literal["Prevencao", "Vencimento", "Atraso"]
ReminderStatus = Literal["Pendente", "Enviado", "Cancelado"]

OPEN_LOAN_STATUSES: tuple[str, ...] = ("Ativo", "Atrasado")

# RN05: prazo padrão por categoria (dias).
DEFAULT_LOAN_DAYS: dict[str, int] = {
    "Ferramentas": 7,
    "Eletrônicos": 14,
    "Livros": 30,
    "Jogos": 30,
    "Outros": 15,
}

MIN_LOAN_DAYS = 1          # RN07
MAX_LOAN_DAYS = 365        # RN07 (prazo acumulado, incluindo renovações)
MAX_RENEWALS = 3           # RN11
LOSS_SUGGESTION_DAYS = 30  # RN16: sugestão a partir do 31º dia de atraso
OVERDUE_REMINDER_DAYS = 7  # RN09: lembretes de atraso do 1º ao 7º dia

ANONYMIZED_CONTACT_NAME = "Contato Removido"  # RN04

# Conservação em 5 estrelas, como no protótipo (Inutilizado 1 … Novo 5).
CONSERVATION_STARS: dict[str, int] = {
    "Inutilizado": 1,
    "Danificado": 2,
    "Desgastado": 3,
    "Bom": 4,
    "Novo": 5,
}

# Nível de amizade (1–4 estrelas) pela quantidade de empréstimos válidos,
# isto é, devolvidos (Encerrado). Perdas não contam. Limites mínimos por nível:
FRIENDSHIP_THRESHOLDS: tuple[tuple[int, int], ...] = ((6, 4), (3, 3), (1, 2), (0, 1))


def friendship_level(valid_loans: int) -> int:
    for minimum, level in FRIENDSHIP_THRESHOLDS:
        if valid_loans >= minimum:
            return level
    return 1
