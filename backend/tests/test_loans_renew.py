"""Renovação: RN07, RN11, RN12."""

from tests.conftest import assert_rule, days


def renew(api, loan, days_added, ref):
    return api.request("PATCH", f"/loans/{loan['id']}/renew", ref=ref, json={"days_added": days_added})


def test_rn12_novo_prazo_conta_a_partir_da_data_de_referencia(api, today):
    loan = api.new_loan(days=7)

    response = renew(api, loan, 10, ref=today + days(2))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["due_date"] == (today + days(12)).isoformat()
    assert body["renewals_count"] == 1
    assert body["renewals_left"] == 2
    assert body["renewals"][0]["previous_due_date"] == (today + days(7)).isoformat()


def test_rn12_renovacao_que_nao_amplia_o_prazo_e_recusada_sem_consumir_o_contador(api, today):
    loan = api.new_loan(days=7)

    response = renew(api, loan, 3, ref=today + days(1))  # hoje+4 < prazo atual (hoje+7)

    assert_rule(response, 409, "RN12")
    assert api.loan(loan["id"])["renewals_count"] == 0


def test_rn11_limite_de_tres_renovacoes(api, today):
    loan = api.new_loan(days=7)
    for n in range(1, 4):
        assert renew(api, loan, 10 * n, ref=today).status_code == 200

    response = renew(api, loan, 40, ref=today)

    assert_rule(response, 409, "RN11")
    assert api.loan(loan["id"])["renewals_count"] == 3


def test_rn07_renovacao_nao_pode_passar_de_365_dias_desde_a_saida(api, today):
    loan = api.new_loan(days=7)

    # 100 dias após a saída + 300 = 400 dias: cada valor é válido, a soma não.
    response = renew(api, loan, 300, ref=today + days(100))

    assert_rule(response, 409, "RN07")
    assert api.loan(loan["id"])["renewals_count"] == 0


def test_renovar_emprestimo_atrasado_volta_a_ativo(api, today):
    loan = api.new_loan(days=7)
    ref = today + days(10)
    assert api.loan(loan["id"], ref=ref)["effective_status"] == "Atrasado"

    body = renew(api, loan, 5, ref=ref).json()

    assert body["due_date"] == (ref + days(5)).isoformat()
    assert body["effective_status"] == "Ativo"


def test_rn12_emprestimo_encerrado_nao_pode_ser_renovado(api, today):
    loan = api.new_loan(days=7)
    api.ok("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    response = renew(api, loan, 10, ref=today)

    assert_rule(response, 409, "RN12")
