"""Erros de regra de negócio e tradução de erros do PostgreSQL para HTTP.

Formato de resposta de erro:
    {"detail": "<mensagem para o Dono>", "rule": "RN03", "action": "archive"}
`rule` e `action` são opcionais; `action` sugere ao frontend a próxima ação.
`fields` (opcional) aponta o campo do formulário: {"email": "E-mail já cadastrado."}.
"""

import logging

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError, OperationalError, SQLAlchemyError

logger = logging.getLogger("emprestaai")


class BusinessError(Exception):
    status_code = status.HTTP_409_CONFLICT

    def __init__(
        self,
        message: str,
        *,
        rule: str | None = None,
        action: str | None = None,
        status_code: int | None = None,
        fields: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.rule = rule
        self.action = action
        self.fields = fields
        if status_code is not None:
            self.status_code = status_code


class NotFoundError(BusinessError):
    status_code = status.HTTP_404_NOT_FOUND


class ValidationRuleError(BusinessError):
    """Dado de entrada inválido segundo uma regra de negócio (ex.: prazo fora de 1–365 dias)."""

    status_code = 422  # Unprocessable Content


def _payload(
    message: str, rule: str | None = None, action: str | None = None, fields: dict[str, str] | None = None
) -> dict:
    body: dict = {"detail": message}
    if rule:
        body["rule"] = rule
    if action:
        body["action"] = action
    if fields:
        body["fields"] = fields
    return body


# Índices únicos do schema.sql → (campo, mensagem). Usado quando duas requisições
# simultâneas passam pela checagem do serviço e o banco barra a segunda.
UNIQUE_VIOLATIONS = {
    "ux_users_email": ("email", "E-mail já cadastrado."),
    "ux_contacts_user_email": ("email", "E-mail já cadastrado."),
    "ux_contacts_user_phone": ("phone", "Telefone já cadastrado."),
    "ux_contacts_user_cpf": ("cpf", "CPF já cadastrado."),
}


def _pg_diag(exc: Exception) -> tuple[str | None, str | None, str | None]:
    diag = getattr(getattr(exc, "orig", None), "diag", None)
    if diag is None:
        return None, None, None
    return diag.sqlstate, diag.message_primary, diag.message_hint


async def business_error_handler(_: Request, exc: BusinessError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code, content=_payload(exc.message, exc.rule, exc.action, exc.fields)
    )


async def integrity_error_handler(_: Request, exc: IntegrityError) -> JSONResponse:
    """Última linha de defesa: violações detectadas pelas constraints/triggers do banco."""
    sqlstate, message, hint = _pg_diag(exc)
    if sqlstate == "23505":  # unique_violation
        constraint = getattr(getattr(getattr(exc, "orig", None), "diag", None), "constraint_name", None)
        if constraint in UNIQUE_VIOLATIONS:
            field, text = UNIQUE_VIOLATIONS[constraint]
            return JSONResponse(status_code=status.HTTP_409_CONFLICT, content=_payload(text, fields={field: text}))
    if sqlstate == "23503":  # foreign_key_violation
        message = "O registro possui histórico vinculado e não pode ser excluído. Considere arquivá-lo."
        hint = hint or "RN03"
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content=_payload(message or "Operação viola uma regra de integridade dos dados.", hint),
    )


async def data_error_handler(_: Request, exc: DataError) -> JSONResponse:
    _, message, hint = _pg_diag(exc)
    return JSONResponse(
        status_code=422,
        content=_payload(message or "Dados inválidos.", hint),
    )


async def database_error_handler(_: Request, exc: SQLAlchemyError) -> JSONResponse:
    """Demais erros do banco (ex.: PostgreSQL fora do ar) — sempre com `detail` legível."""
    logger.exception("Erro de banco de dados não tratado", exc_info=exc)
    if isinstance(exc, OperationalError):
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=_payload("O banco de dados está indisponível no momento. Tente novamente em instantes."),
        )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=_payload("O servidor encontrou um erro ao acessar os dados. Tente novamente em instantes."),
    )


async def _unhandled_errors_as_json(request: Request, call_next):
    """Erros inesperados viram 500 com `detail`, *dentro* do CORSMiddleware.

    Sem isso, o Starlette responde o 500 no ServerErrorMiddleware (camada mais
    externa, sem cabeçalhos CORS) e o navegador mostra apenas "falha de rede".
    """
    try:
        return await call_next(request)
    except Exception:  # noqa: BLE001
        logger.exception("Erro não tratado em %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=_payload("O servidor encontrou um erro inesperado. Tente novamente em instantes."),
        )


def register_exception_handlers(app: FastAPI) -> None:
    """Chame ANTES de adicionar o CORSMiddleware (middlewares adicionados depois ficam por fora)."""
    app.add_exception_handler(BusinessError, business_error_handler)
    app.add_exception_handler(IntegrityError, integrity_error_handler)
    app.add_exception_handler(DataError, data_error_handler)
    app.add_exception_handler(SQLAlchemyError, database_error_handler)
    app.middleware("http")(_unhandled_errors_as_json)
