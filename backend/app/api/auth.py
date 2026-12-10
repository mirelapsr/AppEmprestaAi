"""Rotas de autenticação do Dono: cadastro, login e perfil."""

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.core.errors import BusinessError
from app.core.rate_limit import login_failures, register_attempts, wait_message
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import User
from app.schemas.user import TokenResponse, UserLogin, UserRegister, UserResponse

router = APIRouter(prefix="/auth", tags=["Autenticação"])

EMAIL_TAKEN = "E-mail já cadastrado."
INVALID_CREDENTIALS = "E-mail ou senha incorretos."


def _client_ip(request: Request) -> str:
    # Atrás de um proxy reverso, rode o uvicorn com --proxy-headers para que
    # request.client reflita o IP real (X-Forwarded-For) e não o do proxy.
    return request.client.host if request.client else "desconhecido"


def _too_many(message: str, seconds: int) -> HTTPException:
    return HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS,
        f"{message} Tente novamente em {wait_message(seconds)}.",
        headers={"Retry-After": str(seconds)},
    )


def _find_by_email(db: DbSession, email: str) -> User | None:
    # Espelha o índice único ux_users_email ON lower(email).
    return db.scalar(select(User).where(func.lower(User.email) == email.lower()))


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastrar Dono",
    responses={409: {"description": EMAIL_TAKEN}, 429: {"description": "Muitos cadastros a partir deste IP."}},
)
def register(payload: UserRegister, db: DbSession, request: Request) -> User:
    ip = _client_ip(request)
    wait = register_attempts.retry_after(ip, settings.REGISTER_MAX_PER_HOUR, 3600)
    if wait:
        raise _too_many("Muitas tentativas de cadastro a partir desta conexão.", wait)
    register_attempts.hit(ip)

    if _find_by_email(db, payload.email):
        raise BusinessError(EMAIL_TAKEN, fields={"email": EMAIL_TAKEN})

    user = User(
        name=payload.name,
        email=payload.email,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        # Corrida entre dois cadastros simultâneos com o mesmo e-mail.
        db.rollback()
        raise BusinessError(EMAIL_TAKEN, fields={"email": EMAIL_TAKEN})
    db.refresh(user)
    return user


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Entrar e obter token JWT",
    responses={
        401: {"description": INVALID_CREDENTIALS},
        429: {"description": "Muitas tentativas erradas para este e-mail; aguarde (ver Retry-After)."},
    },
)
def login(payload: UserLogin, db: DbSession, request: Request) -> TokenResponse:
    # Força bruta: conta os erros por e-mail + IP, inclusive de e-mails inexistentes.
    key = f"{_client_ip(request)}|{payload.email}"
    wait = login_failures.retry_after(key, settings.LOGIN_MAX_ATTEMPTS, settings.LOGIN_LOCK_MINUTES * 60)
    if wait:
        raise _too_many("Muitas tentativas de login sem sucesso.", wait)

    user = _find_by_email(db, payload.email)
    # Mesma mensagem para e-mail inexistente e senha errada (evita enumeração).
    if user is None or not verify_password(payload.password, user.password_hash):
        login_failures.hit(key)
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            INVALID_CREDENTIALS,
            headers={"WWW-Authenticate": "Bearer"},
        )

    login_failures.reset(key)
    return TokenResponse(
        access_token=create_access_token(user.id),
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse, summary="Dados do Dono autenticado")
def me(current_user: CurrentUser) -> User:
    return current_user
