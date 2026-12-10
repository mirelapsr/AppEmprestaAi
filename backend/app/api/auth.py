"""Rotas de autenticação do Dono: cadastro, login e perfil."""

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.core.errors import BusinessError
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import User
from app.schemas.user import TokenResponse, UserLogin, UserRegister, UserResponse

router = APIRouter(prefix="/auth", tags=["Autenticação"])

EMAIL_TAKEN = "E-mail já cadastrado."
INVALID_CREDENTIALS = "E-mail ou senha incorretos."


def _find_by_email(db: DbSession, email: str) -> User | None:
    # Espelha o índice único ux_users_email ON lower(email).
    return db.scalar(select(User).where(func.lower(User.email) == email.lower()))


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastrar Dono",
    responses={409: {"description": EMAIL_TAKEN}},
)
def register(payload: UserRegister, db: DbSession) -> User:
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
    responses={401: {"description": INVALID_CREDENTIALS}},
)
def login(payload: UserLogin, db: DbSession) -> TokenResponse:
    user = _find_by_email(db, payload.email)
    # Mesma mensagem para e-mail inexistente e senha errada (evita enumeração).
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            INVALID_CREDENTIALS,
            headers={"WWW-Authenticate": "Bearer"},
        )

    return TokenResponse(
        access_token=create_access_token(user.id),
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse, summary="Dados do Dono autenticado")
def me(current_user: CurrentUser) -> User:
    return current_user
