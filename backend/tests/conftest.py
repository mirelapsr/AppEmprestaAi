"""Infraestrutura dos testes da API.

Os testes rodam contra um PostgreSQL de verdade, porque boa parte das regras de
negócio vive nos triggers de database/schema.sql. Para isso:

  * O banco vem de TEST_DATABASE_URL e o nome dele PRECISA terminar em "_test".
    O schema.sql apaga todas as tabelas antes de recriá-las: esta trava impede
    que os testes destruam o banco de desenvolvimento por engano.
  * O schema é aplicado uma vez por sessão; antes de cada teste as tabelas são
    esvaziadas (TRUNCATE), então cada teste começa com o banco limpo.

Criar o banco de teste (uma vez, como superusuário):
    createdb -U postgres -O emprestador emprestaai_test
Rodar (a partir de backend/):
    $env:TEST_DATABASE_URL = "postgresql://emprestador:<senha>@localhost:5432/emprestaai_test"
    pytest
"""

import itertools
import os
import tempfile
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

import pytest

# --- Configuração ANTES de importar o app (settings é lido na importação) -----

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "").strip()
SCHEMA_SQL = Path(__file__).resolve().parents[2] / "database" / "schema.sql"

if TEST_DATABASE_URL:
    # Variáveis de ambiente têm prioridade sobre backend/.env no pydantic-settings.
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL
    os.environ.setdefault("SECRET_KEY", "chave-de-teste-" + "x" * 40)
    os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="emprestaai-uploads-")
    # A maioria dos testes usa datas simuladas; test_demo_mode.py cobre o modo desligado.
    os.environ["DEMO_MODE"] = "true"


def _require_test_database() -> str:
    if not TEST_DATABASE_URL:
        pytest.fail(
            "Defina TEST_DATABASE_URL apontando para um banco PostgreSQL de teste "
            "(ex.: postgresql://emprestador:<senha>@localhost:5432/emprestaai_test). "
            "Veja as instruções em backend/tests/conftest.py.",
            pytrace=False,
        )
    db_name = urlsplit(TEST_DATABASE_URL).path.lstrip("/")
    if not db_name.endswith("_test"):
        pytest.fail(
            f"Recusado: o banco '{db_name}' não termina em '_test'. Os testes recriam o "
            "schema do zero e apagariam os dados desse banco.",
            pytrace=False,
        )
    return TEST_DATABASE_URL


TABLES = "reminders, history_adjustments, loan_renewals, loans, items, contacts, users"


@pytest.fixture(scope="session")
def database():
    """Recria o schema no banco de teste uma vez por sessão."""
    import psycopg

    url = _require_test_database()
    plain_url = url.replace("postgresql+psycopg://", "postgresql://", 1)
    with psycopg.connect(plain_url, autocommit=True) as conn:
        conn.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
    return plain_url


@pytest.fixture
def client(database):
    """TestClient da API com o banco esvaziado antes de cada teste."""
    import psycopg
    from fastapi.testclient import TestClient

    with psycopg.connect(database, autocommit=True) as conn:
        conn.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE")

    from app.main import app
    from app.core.rate_limit import login_failures, register_attempts

    login_failures.reset()
    register_attempts.reset()

    with TestClient(app) as test_client:
        yield test_client


# --- Datas ---------------------------------------------------------------------

@pytest.fixture
def today() -> date:
    """Hoje no calendário oficial do negócio (America/Sao_Paulo)."""
    from app.core.dates import today_local

    return today_local()


def days(n: int) -> timedelta:
    return timedelta(days=n)


# --- Cliente autenticado com atalhos de domínio -------------------------------

_counter = itertools.count(1)
PASSWORD = "senha-de-teste-123"


class Api:
    """Envia requisições como um Dono autenticado.

    `ref` vira o parâmetro `simulated_date` (data de referência da regra).
    """

    def __init__(self, client, headers: dict[str, str]):
        self.client = client
        self.headers = headers

    def request(self, method: str, path: str, *, ref: date | None = None, json=None, params=None):
        params = dict(params or {})
        if ref is not None:
            params["simulated_date"] = ref.isoformat()
        return self.client.request(method, path, headers=self.headers, params=params, json=json)

    def ok(self, method: str, path: str, **kwargs):
        """Requisição que deve dar certo; devolve o JSON (ou None em 204)."""
        response = self.request(method, path, **kwargs)
        assert response.status_code < 300, f"{method} {path} → {response.status_code}: {response.text}"
        return response.json() if response.content else None

    # Atalhos -------------------------------------------------------------------

    def new_item(self, **fields) -> dict:
        data = {"name": f"Objeto {next(_counter)}", "category": "Ferramentas", **fields}
        return self.ok("POST", "/items", json=data)

    def new_contact(self, **fields) -> dict:
        n = next(_counter)
        data = {"name": f"Amigo {n}", "phone": f"119{n:08d}", **fields}
        return self.ok("POST", "/contacts", json=data)

    def new_loan(self, *, item: dict | None = None, contact: dict | None = None, ref: date | None = None,
                 **fields) -> dict:
        item = item or self.new_item()
        contact = contact or self.new_contact()
        data = {"item_id": item["id"], "contact_id": contact["id"], **fields}
        return self.ok("POST", "/loans", ref=ref, json=data)

    def item(self, item_id: int) -> dict:
        return self.ok("GET", f"/items/{item_id}")

    def loan(self, loan_id: int, *, ref: date | None = None) -> dict:
        return self.ok("GET", f"/loans/{loan_id}", ref=ref)


def login_as(client, email: str) -> Api:
    """Cadastra (se preciso) e autentica um Dono."""
    client.post("/auth/register", json={"name": "Dono Teste", "email": email, "password": PASSWORD})
    response = client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return Api(client, {"Authorization": f"Bearer {response.json()['access_token']}"})


@pytest.fixture
def production(monkeypatch):
    """API como em produção: DEMO_MODE desligado (sem simulação de datas futuras)."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "DEMO_MODE", False)


@pytest.fixture
def api(client) -> Api:
    return login_as(client, "dono@teste.com")


def assert_rule(response, status_code: int, rule: str | None = None):
    """Confere o status HTTP e o código da regra de negócio na resposta de erro."""
    assert response.status_code == status_code, response.text
    if rule is not None:
        assert response.json().get("rule") == rule, response.text
