"""DEMO_MODE: só libera simular datas FUTURAS (avançar o tempo na demonstração).

Datas passadas valem sempre, inclusive em produção: o Dono precisa registrar o
histórico real de empréstimos que aconteceram antes de começar a usar o sistema.
"""

from tests.conftest import days


def test_modo_demo_aceita_data_simulada_futura(api, today):
    loan = api.new_loan(days=7)

    assert api.loan(loan["id"], ref=today + days(10))["effective_status"] == "Atrasado"


def test_fora_do_modo_demo_data_de_referencia_futura_e_recusada(api, today, production):
    response = api.request("GET", "/loans", ref=today + days(10))

    assert response.status_code == 422, response.text
    assert "não pode ser futura" in response.json()["detail"]


def test_fora_do_modo_demo_acao_com_data_futura_e_recusada_e_nada_muda(api, today, production):
    item = api.new_item()

    response = api.request(
        "POST", "/loans", ref=today + days(5),
        json={"item_id": item["id"], "contact_id": api.new_contact()["id"]},
    )

    assert response.status_code == 422, response.text
    assert api.item(item["id"])["status"] == "Disponível"


def test_fora_do_modo_demo_data_de_referencia_passada_e_aceita(api, today, production):
    loan = api.new_loan(loan_date=(today - days(20)).isoformat(), days=7)

    body = api.loan(loan["id"], ref=today - days(10))

    assert body["reference_date"] == (today - days(10)).isoformat()
    assert body["effective_status"] == "Atrasado"


def test_fora_do_modo_demo_sem_data_usa_hoje(api, today, production):
    assert api.ok("GET", "/reminders")["reference_date"] == today.isoformat()


def test_config_publica_informa_o_modo_demo(client, production):
    assert client.get("/config").json() == {"demo_mode": False}


def test_config_publica_informa_modo_demo_ligado(client):
    assert client.get("/config").json() == {"demo_mode": True}
