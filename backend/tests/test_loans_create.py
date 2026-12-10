"""Criação de empréstimo: RN01, RN03, RN04, RN05, RN07."""

import pytest

from tests.conftest import assert_rule, days

PRAZO_PADRAO = {"Ferramentas": 7, "Eletrônicos": 14, "Livros": 30, "Jogos": 30, "Outros": 15}


@pytest.mark.parametrize(("categoria", "dias"), PRAZO_PADRAO.items())
def test_rn05_prazo_padrao_por_categoria(api, today, categoria, dias):
    loan = api.new_loan(item=api.new_item(category=categoria))

    assert loan["loan_date"] == today.isoformat()
    assert loan["due_date"] == (today + days(dias)).isoformat()


def test_rn05_prazo_informado_sobrescreve_o_padrao(api, today):
    loan = api.new_loan(days=3)

    assert loan["due_date"] == (today + days(3)).isoformat()


def test_emprestimo_nasce_ativo_e_objeto_fica_emprestado(api):
    item = api.new_item()

    loan = api.new_loan(item=item)

    assert loan["status"] == "Ativo"
    assert loan["effective_status"] == "Ativo"
    assert loan["renewals_left"] == 3
    assert api.item(item["id"])["status"] == "Emprestado"


def test_rn01_objeto_ja_emprestado_nao_pode_sair_de_novo(api):
    item = api.new_item()
    api.new_loan(item=item)

    response = api.request("POST", "/loans", json={"item_id": item["id"], "contact_id": api.new_contact()["id"]})

    assert_rule(response, 409, "RN01")


def test_rn01_objeto_inutilizado_nao_pode_ser_emprestado(api):
    item = api.new_item(conservation_state="Inutilizado")

    response = api.request("POST", "/loans", json={"item_id": item["id"], "contact_id": api.new_contact()["id"]})

    assert_rule(response, 409, "RN01")
    assert response.json()["action"] == "edit_item"


def test_rn01_objeto_arquivado_nao_pode_ser_emprestado(api):
    item = api.new_item()
    api.ok("PATCH", f"/items/{item['id']}/archive")

    response = api.request("POST", "/loans", json={"item_id": item["id"], "contact_id": api.new_contact()["id"]})

    assert_rule(response, 409, "RN01")


def test_rn03_amigo_arquivado_nao_recebe_emprestimo(api):
    contact = api.new_contact()
    api.ok("PATCH", f"/contacts/{contact['id']}/archive")

    response = api.request("POST", "/loans", json={"item_id": api.new_item()["id"], "contact_id": contact["id"]})

    assert_rule(response, 409, "RN03")


def test_rn04_amigo_anonimizado_nao_recebe_emprestimo(api):
    contact = api.new_contact()
    api.ok("POST", f"/contacts/{contact['id']}/anonymize")

    response = api.request("POST", "/loans", json={"item_id": api.new_item()["id"], "contact_id": contact["id"]})

    assert_rule(response, 409, "RN04")


def test_rn07_prazo_no_mesmo_dia_da_saida_e_recusado(api, today):
    response = api.request(
        "POST", "/loans",
        json={"item_id": api.new_item()["id"], "contact_id": api.new_contact()["id"], "due_date": today.isoformat()},
    )

    assert_rule(response, 422, "RN07")


def test_rn07_prazo_de_365_dias_e_aceito(api, today):
    loan = api.new_loan(due_date=(today + days(365)).isoformat())

    assert loan["due_date"] == (today + days(365)).isoformat()


def test_rn07_prazo_acima_de_365_dias_e_recusado(api, today):
    response = api.request(
        "POST", "/loans",
        json={
            "item_id": api.new_item()["id"],
            "contact_id": api.new_contact()["id"],
            "due_date": (today + days(366)).isoformat(),
        },
    )

    assert_rule(response, 422, "RN07")


def test_data_de_saida_posterior_a_data_atual_e_recusada(api, today):
    response = api.request(
        "POST", "/loans",
        json={
            "item_id": api.new_item()["id"],
            "contact_id": api.new_contact()["id"],
            "loan_date": (today + days(1)).isoformat(),
        },
    )

    assert response.status_code == 422, response.text
