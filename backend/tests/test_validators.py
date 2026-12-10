"""Validadores puros (sem banco): CPF, telefone e nível de amizade."""

import pytest

from app.core.domain import friendship_level
from app.core.validators import is_valid_cpf, normalize_cpf, normalize_phone


@pytest.mark.parametrize("cpf", ["52998224725", "11144477735"])
def test_cpf_valido(cpf):
    assert is_valid_cpf(cpf)


@pytest.mark.parametrize("cpf", ["52998224724", "11111111111", "1234567890", "abcdefghijk"])
def test_cpf_invalido(cpf):
    assert not is_valid_cpf(cpf)


def test_cpf_com_mascara_e_normalizado_e_vazio_vira_none():
    assert normalize_cpf("529.982.247-25") == "52998224725"
    assert normalize_cpf("   ") is None


@pytest.mark.parametrize(
    ("entrada", "esperado"),
    [("(11) 98765-4321", "11987654321"), ("11 3456-7890", "1134567890")],
)
def test_telefone_e_normalizado_para_digitos(entrada, esperado):
    assert normalize_phone(entrada) == esperado


@pytest.mark.parametrize("telefone", ["98765-4321", "(01) 98765-4321", "(11) 88765-4321", ""])
def test_telefone_invalido_e_recusado(telefone):
    with pytest.raises(ValueError):
        normalize_phone(telefone)


@pytest.mark.parametrize(("devolvidos", "nivel"), [(0, 1), (1, 2), (2, 2), (3, 3), (5, 3), (6, 4), (50, 4)])
def test_nivel_de_amizade_por_emprestimos_devolvidos(devolvidos, nivel):
    assert friendship_level(devolvidos) == nivel
