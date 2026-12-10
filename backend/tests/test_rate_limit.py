"""Limite de tentativas: login (força bruta) e cadastro (abuso)."""

from tests.conftest import PASSWORD

WRONG = "senha-errada-123"


def register(client, email):
    return client.post("/auth/register", json={"name": "Dona", "email": email, "password": PASSWORD})


def login(client, email, password):
    return client.post("/auth/login", json={"email": email, "password": password})


def test_login_bloqueado_apos_5_erros_mesmo_com_a_senha_certa(client):
    register(client, "alvo@teste.com")
    for _ in range(5):
        assert login(client, "alvo@teste.com", WRONG).status_code == 401

    response = login(client, "alvo@teste.com", PASSWORD)

    assert response.status_code == 429, response.text
    assert int(response.headers["Retry-After"]) > 0
    assert "tentativas" in response.json()["detail"]


def test_bloqueio_de_login_vale_so_para_o_email_atacado(client):
    register(client, "alvo@teste.com")
    register(client, "outra@teste.com")
    for _ in range(5):
        login(client, "alvo@teste.com", WRONG)

    assert login(client, "outra@teste.com", PASSWORD).status_code == 200


def test_bloqueio_ignora_maiusculas_no_email(client):
    register(client, "alvo@teste.com")
    for variante in ["ALVO@teste.com", "Alvo@Teste.com", "alvo@TESTE.COM", "aLvo@teste.com", "alvO@teste.com"]:
        login(client, variante, WRONG)

    assert login(client, "alvo@teste.com", PASSWORD).status_code == 429


def test_login_certo_zera_o_contador_de_erros(client):
    register(client, "dona@teste.com")
    for _ in range(4):
        login(client, "dona@teste.com", WRONG)
    assert login(client, "dona@teste.com", PASSWORD).status_code == 200

    statuses = [login(client, "dona@teste.com", WRONG).status_code for _ in range(4)]

    assert statuses == [401] * 4


def test_cadastro_limitado_a_10_por_hora_por_ip(client):
    statuses = [register(client, f"pessoa{n}@teste.com").status_code for n in range(11)]

    assert statuses[:10] == [201] * 10
    assert statuses[10] == 429
