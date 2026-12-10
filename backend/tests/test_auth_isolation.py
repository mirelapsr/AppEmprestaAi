"""Autenticação e isolamento entre Donos (RN10: só o Dono age sobre seus registros)."""

from tests.conftest import PASSWORD, login_as


def test_rota_protegida_sem_token_responde_401(client):
    assert client.get("/items").status_code == 401


def test_token_invalido_responde_401(client):
    response = client.get("/items", headers={"Authorization": "Bearer token-falso"})

    assert response.status_code == 401


def test_login_nao_revela_se_o_email_existe(client):
    login_as(client, "existe@teste.com")

    wrong_password = client.post("/auth/login", json={"email": "existe@teste.com", "password": "senha-errada-1"})
    unknown_email = client.post("/auth/login", json={"email": "nao-existe@teste.com", "password": PASSWORD})

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json()["detail"] == unknown_email.json()["detail"]


def test_email_ja_cadastrado_e_recusado_sem_diferenciar_maiusculas(client):
    login_as(client, "dona@teste.com")

    response = client.post(
        "/auth/register", json={"name": "Outra", "email": "DONA@Teste.com", "password": PASSWORD}
    )

    assert response.status_code == 409


def test_resposta_de_login_nao_expoe_hash_da_senha(client):
    client.post("/auth/register", json={"name": "Dona", "email": "hash@teste.com", "password": PASSWORD})

    body = client.post("/auth/login", json={"email": "hash@teste.com", "password": PASSWORD}).json()

    assert "password_hash" not in body["user"]


def test_dono_nao_ve_nem_altera_registros_de_outro_dono(client):
    ana = login_as(client, "ana@teste.com")
    bia = login_as(client, "bia@teste.com")
    item = ana.new_item()
    loan = ana.new_loan(item=item)

    assert bia.ok("GET", "/items") == []
    assert bia.ok("GET", "/loans") == []
    assert bia.request("GET", f"/loans/{loan['id']}").status_code == 404
    assert bia.request("PATCH", f"/loans/{loan['id']}/return",
                       json={"return_condition": "Sem Alteração"}).status_code == 404
    assert bia.request("DELETE", f"/items/{item['id']}").status_code == 404
    assert ana.loan(loan["id"])["status"] == "Ativo"


def test_dono_nao_empresta_objeto_de_outro_dono(client):
    ana = login_as(client, "ana@teste.com")
    bia = login_as(client, "bia@teste.com")
    item_da_ana = ana.new_item()

    response = bia.request(
        "POST", "/loans", json={"item_id": item_da_ana["id"], "contact_id": bia.new_contact()["id"]}
    )

    assert response.status_code == 404
