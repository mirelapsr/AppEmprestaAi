"""Devolução parcial de conjunto (RN15), perda (RN16) e recuperação (RN17)."""

from tests.conftest import assert_rule, days


def test_rn15_devolucao_parcial_so_vale_para_conjuntos(api):
    loan = api.new_loan(item=api.new_item(is_set=False))

    response = api.request("POST", f"/loans/{loan['id']}/partial-return", json={"description": "Voltou metade"})

    assert_rule(response, 409, "RN15")


def test_rn15_devolucao_parcial_mantem_o_emprestimo_aberto(api):
    item = api.new_item(name="Coleção de livros", category="Livros", is_set=True, set_size=7)
    loan = api.new_loan(item=item)

    response = api.request(
        "POST", f"/loans/{loan['id']}/partial-return", json={"description": "Volumes 1 a 5 devolvidos"}
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "Ativo"
    assert body["adjustments"][0]["adjustment_type"] == "Devolução Parcial"
    assert api.item(item["id"])["status"] == "Emprestado"


def test_rn16_declarar_perda_finaliza_emprestimo_e_objeto(api, today):
    item = api.new_item()
    loan = api.new_loan(item=item)

    body = api.ok("PATCH", f"/loans/{loan['id']}/lost", ref=today + days(3))

    assert body["status"] == "Perdido"
    assert body["lost_date"] == (today + days(3)).isoformat()
    assert api.item(item["id"])["status"] == "Perdido"


def test_rn16_emprestimo_perdido_nao_pode_ser_renovado_nem_devolvido(api, today):
    loan = api.new_loan()
    api.ok("PATCH", f"/loans/{loan['id']}/lost")

    renew = api.request("PATCH", f"/loans/{loan['id']}/renew", ref=today, json={"days_added": 10})
    give_back = api.request("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    assert_rule(renew, 409, "RN12")
    assert_rule(give_back, 409, "RN13")


def test_rn17_recuperar_objeto_perdido_volta_a_disponivel_e_preserva_a_perda(api, today):
    item = api.new_item(conservation_state="Novo")
    loan = api.new_loan(item=item)
    api.ok("PATCH", f"/loans/{loan['id']}/lost")

    detail = api.ok(
        "PATCH", f"/items/{item['id']}/recover", ref=today + days(2),
        json={"conservation_state": "Desgastado", "description": "Achado na garagem"},
    )

    assert detail["status"] == "Disponível"
    assert detail["conservation_state"] == "Desgastado"
    assert detail["adjustments"][0]["adjustment_type"] == "Recuperação"
    assert api.loan(loan["id"])["status"] == "Perdido"


def test_rn17_so_objeto_perdido_pode_ser_recuperado(api):
    item = api.new_item()

    response = api.request("PATCH", f"/items/{item['id']}/recover", json={"conservation_state": "Bom"})

    assert_rule(response, 409, "RN17")
