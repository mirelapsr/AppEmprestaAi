"""Devolução total: RN13, RN14."""

from tests.conftest import assert_rule, days


def give_back(api, loan, condition, **extra):
    return api.request("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": condition, **extra})


def test_devolucao_sem_alteracao_encerra_e_libera_o_objeto(api, today):
    item = api.new_item(conservation_state="Bom")
    loan = api.new_loan(item=item)

    body = give_back(api, loan, "Sem Alteração").json()

    assert body["status"] == "Encerrado"
    assert body["return_date"] == today.isoformat()
    item = api.item(item["id"])
    assert item["status"] == "Disponível"
    assert item["conservation_state"] == "Bom"
    assert item["last_damage_alert"] is None


def test_rn14_dano_leve_gera_alerta_sem_mudar_a_conservacao(api):
    item = api.new_item(conservation_state="Bom")
    loan = api.new_loan(item=item)

    give_back(api, loan, "Dano Leve")

    item = api.item(item["id"])
    assert item["conservation_state"] == "Bom"
    assert "Dano leve" in item["last_damage_alert"]
    assert item["can_be_loaned"] is True


def test_rn14_dano_grave_marca_o_objeto_como_danificado(api):
    item = api.new_item(conservation_state="Novo")

    give_back(api, api.new_loan(item=item), "Dano Grave")

    assert api.item(item["id"])["conservation_state"] == "Danificado"


def test_rn14_inutilizado_tira_o_objeto_de_novos_emprestimos(api):
    item = api.new_item()
    give_back(api, api.new_loan(item=item), "Inutilizado")

    response = api.request("POST", "/loans", json={"item_id": item["id"], "contact_id": api.new_contact()["id"]})

    assert api.item(item["id"])["conservation_state"] == "Inutilizado"
    assert_rule(response, 409, "RN01")
    loanable = api.ok("GET", "/items", params={"loanable": "true"})
    assert item["id"] not in [i["id"] for i in loanable]


def test_rn13_estado_de_devolucao_e_obrigatorio(api):
    loan = api.new_loan()

    response = api.request("PATCH", f"/loans/{loan['id']}/return", json={})

    assert response.status_code == 422


def test_rn13_emprestimo_encerrado_nao_recebe_nova_devolucao(api):
    loan = api.new_loan()
    give_back(api, loan, "Sem Alteração")

    assert_rule(give_back(api, loan, "Sem Alteração"), 409, "RN13")


def test_rn13_devolucao_nao_pode_ser_anterior_a_saida(api, today):
    loan = api.new_loan()

    response = give_back(api, loan, "Sem Alteração", return_date=(today - days(1)).isoformat())

    assert_rule(response, 422, "RN13")
