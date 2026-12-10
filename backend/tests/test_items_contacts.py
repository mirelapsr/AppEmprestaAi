"""Arquivamento, exclusão e LGPD de objetos e amigos: RN03, RN04."""

from tests.conftest import assert_rule


def test_rn03_objeto_com_emprestimo_em_andamento_nao_pode_ser_arquivado(api):
    item = api.new_item()
    api.new_loan(item=item)

    assert_rule(api.request("PATCH", f"/items/{item['id']}/archive"), 409, "RN03")


def test_rn03_objeto_com_historico_nao_pode_ser_excluido_e_sugere_arquivar(api):
    item = api.new_item()
    loan = api.new_loan(item=item)
    api.ok("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    response = api.request("DELETE", f"/items/{item['id']}")

    assert_rule(response, 409, "RN03")
    assert response.json()["action"] == "archive"


def test_objeto_sem_historico_pode_ser_excluido(api):
    item = api.new_item()

    assert api.request("DELETE", f"/items/{item['id']}").status_code == 204
    assert api.request("GET", f"/items/{item['id']}").status_code == 404


def test_codigo_do_objeto_e_sequencial_por_dono(api):
    assert [api.new_item()["code"] for _ in range(3)] == ["0001", "0002", "0003"]


def test_rn03_amigo_com_emprestimo_em_andamento_nao_pode_ser_arquivado(api):
    contact = api.new_contact()
    api.new_loan(contact=contact)

    assert_rule(api.request("PATCH", f"/contacts/{contact['id']}/archive"), 409, "RN03")


def test_rn04_anonimizar_apaga_dados_pessoais_e_preserva_o_historico(api):
    contact = api.new_contact(email="ana@example.com", cpf="529.982.247-25")
    loan = api.new_loan(contact=contact)
    api.ok("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    body = api.ok("POST", f"/contacts/{contact['id']}/anonymize")

    assert body["name"] == "Contato Removido"
    assert (body["phone"], body["email"], body["cpf"]) == (None, None, None)
    assert body["anonymized"] is True and body["selectable"] is False
    assert api.loan(loan["id"])["contact"]["name"] == "Contato Removido"


def test_rn04_amigo_anonimizado_nao_pode_ser_editado_nem_desarquivado(api):
    contact = api.new_contact()
    api.ok("POST", f"/contacts/{contact['id']}/anonymize")

    edit = api.request("PUT", f"/contacts/{contact['id']}", json={"name": "Volta", "phone": "11912345678"})
    unarchive = api.request("PATCH", f"/contacts/{contact['id']}/unarchive")

    assert_rule(edit, 409, "RN04")
    assert_rule(unarchive, 409, "RN04")


def test_telefone_duplicado_e_recusado_no_campo_certo(api):
    api.new_contact(phone="(11) 98888-7777")

    response = api.request("POST", "/contacts", json={"name": "Outro", "phone": "11988887777"})

    assert response.status_code == 409
    assert "phone" in response.json()["fields"]


def test_nivel_de_amizade_cresce_com_emprestimos_devolvidos(api):
    contact = api.new_contact()
    for _ in range(3):
        loan = api.new_loan(contact=contact)
        api.ok("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    body = api.ok("GET", f"/contacts/{contact['id']}")

    assert body["valid_loans_count"] == 3
    assert body["friendship_level"] == 3
