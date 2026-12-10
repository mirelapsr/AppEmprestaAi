"""Dependências compartilhadas das rotas."""

from datetime import date
from typing import Annotated

from fastapi import Depends, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dates import resolve_reference_date
from app.core.security import decode_access_token
from app.models.user import User

# auto_error=False para devolver 401 (e não 403) quando o header estiver ausente.
# No /docs, o botão "Authorize" pede apenas o token (sem o prefixo "Bearer").
bearer_scheme = HTTPBearer(auto_error=False, description="Token JWT obtido em /auth/login")

DbSession = Annotated[Session, Depends(get_db)]


def _unauthorized(detail: str = "Não autenticado.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized()

    payload = decode_access_token(credentials.credentials)
    if payload is None:
        raise _unauthorized("Token inválido ou expirado.")

    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise _unauthorized("Token inválido ou expirado.")

    user = db.get(User, user_id)
    if user is None:
        raise _unauthorized("Usuário não encontrado.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def reference_date(
    simulated_date: Annotated[
        date | None,
        Query(
            description="Data de referência/simulada (AAAA-MM-DD) no calendário de America/Sao_Paulo. "
            "Padrão: hoje em Brasília.",
        ),
    ] = None,
) -> date:
    return resolve_reference_date(simulated_date)


RefDate = Annotated[date, Depends(reference_date)]
