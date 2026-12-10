"""Normalização e validação de dados pessoais (telefone, e-mail, CPF).

Regra única usada pelos schemas (entrada da API) e pelos serviços (checagem de
duplicidade), para que o valor comparado seja exatamente o valor persistido:
    e-mail   → strip().lower()
    telefone → apenas dígitos, 10 (fixo) ou 11 (celular) com DDD
    CPF      → apenas dígitos, 11, com dígitos verificadores válidos
"""

import re

_NON_DIGITS = re.compile(r"\D")

PHONE_MESSAGE = "Informe o telefone com DDD: 10 dígitos (fixo) ou 11 (celular)."
CPF_MESSAGE = "CPF inválido. Confira os 11 dígitos."


def only_digits(value: str) -> str:
    return _NON_DIGITS.sub("", value)


def require_text(value, message: str, *, min_length: int = 1) -> str:
    """Campo obrigatório: rejeita ausente, vazio ou só espaços."""
    if value is None or not isinstance(value, str):
        raise ValueError(message)
    value = value.strip()
    if len(value) < min_length:
        raise ValueError(message)
    return value


def normalize_email(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip().lower()
    return value or None


def normalize_phone(value) -> str:
    if value is None or (isinstance(value, str) and not value.strip()):
        raise ValueError("Informe o telefone.")
    if not isinstance(value, str):
        raise ValueError(PHONE_MESSAGE)
    digits = only_digits(value)
    if len(digits) not in (10, 11):
        raise ValueError(PHONE_MESSAGE)
    if digits[0] == "0" or digits[1] == "0":
        raise ValueError("DDD inválido. Informe o DDD sem o zero inicial, ex.: (11).")
    if len(digits) == 11 and digits[2] != "9":
        raise ValueError("Celular com 11 dígitos deve começar com 9 após o DDD.")
    return digits


def is_valid_cpf(digits: str) -> bool:
    if len(digits) != 11 or not digits.isdigit() or digits == digits[0] * 11:
        return False
    for size in (9, 10):
        total = sum(int(d) * w for d, w in zip(digits[:size], range(size + 1, 1, -1)))
        check = (total * 10) % 11 % 10
        if check != int(digits[size]):
            return False
    return True


def normalize_cpf(value) -> str | None:
    """CPF opcional: vazio → None; senão, 11 dígitos com verificadores válidos."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(CPF_MESSAGE)
    if not value.strip():
        return None
    digits = only_digits(value)
    if not is_valid_cpf(digits):
        raise ValueError(CPF_MESSAGE)
    return digits
