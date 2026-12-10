"""Situação calculada na data de referência: RN06, RN08, RN16 (sugestão de perda)."""

from tests.conftest import days


def test_rn08_no_dia_do_prazo_o_emprestimo_ainda_esta_ativo(api, today):
    loan = api.new_loan(days=7)

    loan = api.loan(loan["id"], ref=today + days(7))

    assert loan["effective_status"] == "Ativo"
    assert loan["days_overdue"] == 0


def test_rn08_no_dia_seguinte_ao_prazo_fica_atrasado_sem_tolerancia(api, today):
    loan = api.new_loan(days=7)

    loan = api.loan(loan["id"], ref=today + days(8))

    assert loan["effective_status"] == "Atrasado"
    assert loan["days_overdue"] == 1


def test_rn06_prazo_vence_as_23h59_de_brasilia(api):
    loan = api.new_loan()

    assert loan["due_at"].startswith(f"{loan['due_date']}T23:59:59")
    assert loan["due_at"].endswith("-03:00")


def test_rn16_com_30_dias_de_atraso_ainda_nao_sugere_perda(api, today):
    loan = api.new_loan(days=7)

    loan = api.loan(loan["id"], ref=today + days(7 + 30))

    assert loan["days_overdue"] == 30
    assert loan["suggest_mark_lost"] is False


def test_rn16_a_partir_do_31o_dia_de_atraso_sugere_perda(api, today):
    loan = api.new_loan(days=7)

    loan = api.loan(loan["id"], ref=today + days(7 + 31))

    assert loan["suggest_mark_lost"] is True


def test_filtro_atrasado_usa_a_data_de_referencia(api, today):
    curto = api.new_loan(days=2)
    api.new_loan(days=20)

    atrasados = api.ok("GET", "/loans", ref=today + days(5), params={"status": "Atrasado"})
    ativos = api.ok("GET", "/loans", ref=today + days(5), params={"status": "Ativo"})

    assert [loan["id"] for loan in atrasados] == [curto["id"]]
    assert len(ativos) == 1 and ativos[0]["id"] != curto["id"]
