"""Data simulada só no modo de demonstração (DEMO_MODE).

Fora do modo demo, ninguém pode avaliar regras nem registrar ações numa data
diferente de hoje: isso permitiria forjar empréstimos, devoluções e perdas
retroativas ou futuras.
"""

import pytest

from app.core.config import settings
from tests.conftest import days


@pytest.fixture
def production(monkeypatch):
    monkeypatch.setattr(settings, "DEMO_MODE", False)


def test_modo_demo_aceita_data_simulada(api, today):
    loan = api.new_loan(days=7)

    assert api.loan(loan["id"], ref=today + days(10))["effective_status"] == "Atrasado"


def test_fora_do_modo_demo_consulta_com_data_simulada_e_recusada(api, today, production):
    response = api.request("GET", "/loans", ref=today + days(10))

    assert response.status_code == 403, response.text
    assert "demonstração" in response.json()["detail"]


def test_fora_do_modo_demo_acao_retroativa_e_recusada_e_nada_muda(api, today, production):
    item = api.new_item()

    response = api.request(
        "POST", "/loans", ref=today - days(30),
        json={"item_id": item["id"], "contact_id": api.new_contact()["id"]},
    )

    assert response.status_code == 403, response.text
    assert api.item(item["id"])["status"] == "Disponível"


def test_fora_do_modo_demo_a_data_de_hoje_continua_aceita(api, today, production):
    loan = api.new_loan(ref=today)

    assert api.loan(loan["id"], ref=today)["reference_date"] == today.isoformat()


def test_fora_do_modo_demo_sem_data_usa_hoje(api, today, production):
    assert api.ok("GET", "/reminders")["reference_date"] == today.isoformat()


def test_config_publica_informa_o_modo_demo(client, production):
    assert client.get("/config").json() == {"demo_mode": False}


def test_config_publica_informa_modo_demo_ligado(client):
    assert client.get("/config").json() == {"demo_mode": True}
