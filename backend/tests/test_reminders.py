"""Lembretes calculados na data de referência (RN09)."""

from tests.conftest import days


def reminders_on(api, ref):
    return api.ok("GET", "/reminders", ref=ref)


def types_today(api, ref):
    return [r["reminder_type"] for r in reminders_on(api, ref)["today"]]


def test_rn09_vespera_do_prazo_gera_lembrete_de_prevencao(api, today):
    api.new_loan(days=7)

    assert types_today(api, today + days(6)) == ["Prevencao"]


def test_rn09_dia_do_prazo_gera_lembrete_de_vencimento(api, today):
    api.new_loan(days=7)

    assert types_today(api, today + days(7)) == ["Vencimento"]


def test_rn09_atraso_gera_lembrete_com_o_dia_de_atraso(api, today):
    api.new_loan(days=7)

    occurrences = reminders_on(api, today + days(7 + 3))["today"]

    assert [(r["reminder_type"], r["overdue_day"]) for r in occurrences] == [("Atraso", 3)]


def test_rn09_lembretes_de_atraso_cessam_no_8o_dia(api, today):
    api.new_loan(days=7)

    assert types_today(api, today + days(7 + 7)) == ["Atraso"]
    assert types_today(api, today + days(7 + 8)) == []


def test_rn09_emprestimo_encerrado_nao_gera_lembretes(api, today):
    loan = api.new_loan(days=7)
    api.ok("PATCH", f"/loans/{loan['id']}/return", json={"return_condition": "Sem Alteração"})

    assert types_today(api, today + days(7)) == []


def test_lembretes_desativados_nao_listam_nada(api, today):
    api.new_loan(days=7)
    api.ok("PATCH", "/reminders/settings", json={"reminders_enabled": False})

    body = reminders_on(api, today + days(7))

    assert body["reminders_enabled"] is False
    assert body["today"] == [] and body["upcoming"] == []
    assert body["notice"]
