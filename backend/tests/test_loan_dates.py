"""Datas reais de empréstimo, devolução e perda — em produção (sem DEMO_MODE).

Regras:
  * datas passadas e a de hoje são aceitas; datas futuras, recusadas (422);
  * devolução e perda não podem ser anteriores à data do empréstimo;
  * o prazo vem depois da saída (RN07: no mínimo 1 dia), então um empréstimo
    antigo cadastrado hoje já aparece Atrasado se o prazo passou.
"""

import pytest

from tests.conftest import assert_rule, days

pytestmark = pytest.mark.usefixtures("production")


def create(api, **fields):
    return api.request(
        "POST", "/loans",
        json={"item_id": api.new_item()["id"], "contact_id": api.new_contact()["id"], **fields},
    )


def old_loan(api, today, *, ago=60, prazo=7):
    return api.new_loan(loan_date=(today - days(ago)).isoformat(), days=prazo)


# --- Empréstimo ------------------------------------------------------------------

def test_emprestimo_com_data_passada_e_aceito_e_ja_aparece_atrasado(api, today):
    loan = old_loan(api, today, ago=60, prazo=7)

    assert loan["loan_date"] == (today - days(60)).isoformat()
    assert loan["due_date"] == (today - days(53)).isoformat()
    assert loan["effective_status"] == "Atrasado"
    assert loan["days_overdue"] == 53


def test_emprestimo_antigo_com_prazo_ainda_valido_fica_ativo(api, today):
    loan = old_loan(api, today, ago=10, prazo=30)

    assert loan["effective_status"] == "Ativo"


def test_emprestimo_com_data_futura_e_recusado(api, today):
    response = create(api, loan_date=(today + days(1)).isoformat())

    assert response.status_code == 422, response.text
    assert "não pode ser futura" in response.json()["detail"]


def test_prazo_anterior_a_data_do_emprestimo_e_recusado(api, today):
    response = create(
        api, loan_date=(today - days(10)).isoformat(), due_date=(today - days(11)).isoformat()
    )

    assert_rule(response, 422, "RN07")


# --- Devolução -------------------------------------------------------------------

def give_back(api, loan, return_date):
    return api.request(
        "PATCH", f"/loans/{loan['id']}/return",
        json={"return_condition": "Sem Alteração", "return_date": return_date.isoformat()},
    )


def test_devolucao_em_data_passada_depois_do_emprestimo_e_aceita(api, today):
    loan = old_loan(api, today, ago=60)

    response = give_back(api, loan, today - days(40))

    assert response.status_code == 200, response.text
    assert response.json()["return_date"] == (today - days(40)).isoformat()
    assert response.json()["status"] == "Encerrado"


def test_devolucao_no_mesmo_dia_do_emprestimo_e_aceita(api, today):
    loan = old_loan(api, today, ago=60)

    assert give_back(api, loan, today - days(60)).status_code == 200


def test_devolucao_com_data_futura_e_recusada(api, today):
    loan = old_loan(api, today)

    response = give_back(api, loan, today + days(1))

    assert_rule(response, 422, "RN13")
    assert "não pode ser futura" in response.json()["detail"]


def test_devolucao_anterior_ao_emprestimo_e_recusada(api, today):
    loan = old_loan(api, today, ago=60)

    response = give_back(api, loan, today - days(61))

    assert_rule(response, 422, "RN13")
    assert "anterior à data do empréstimo" in response.json()["detail"]


# --- Perda -----------------------------------------------------------------------

def mark_lost(api, loan, lost_date=None):
    body = None if lost_date is None else {"lost_date": lost_date.isoformat()}
    return api.request("PATCH", f"/loans/{loan['id']}/lost", json=body)


def test_perda_em_data_passada_depois_do_emprestimo_e_aceita(api, today):
    item = api.new_item()
    loan = api.new_loan(item=item, loan_date=(today - days(90)).isoformat(), days=7)

    response = mark_lost(api, loan, today - days(30))

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "Perdido"
    assert response.json()["lost_date"] == (today - days(30)).isoformat()
    assert api.item(item["id"])["status"] == "Perdido"


def test_perda_sem_data_usa_hoje(api, today):
    loan = old_loan(api, today)

    assert mark_lost(api, loan).json()["lost_date"] == today.isoformat()


def test_perda_com_data_futura_e_recusada(api, today):
    loan = old_loan(api, today)

    response = mark_lost(api, loan, today + days(1))

    assert_rule(response, 422, "RN16")
    assert "não pode ser futura" in response.json()["detail"]
    assert api.loan(loan["id"])["status"] == "Ativo"


def test_perda_anterior_ao_emprestimo_e_recusada(api, today):
    loan = old_loan(api, today, ago=60)

    response = mark_lost(api, loan, today - days(61))

    assert_rule(response, 422, "RN16")
    assert "anterior à data do empréstimo" in response.json()["detail"]
