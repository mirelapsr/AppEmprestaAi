"""Schemas Pydantic de autenticação. Nenhum deles expõe `password_hash`."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.validators import require_text


def _normalize_email(value: str) -> str:
    return value.strip().lower()


class UserRegister(BaseModel):
    name: str = Field(max_length=120, examples=["Mirela Rodrigues"])
    email: EmailStr = Field(examples=["dono@example.com"])
    password: str = Field(min_length=8, max_length=72, examples=["emprestaai123"])

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value) -> str:
        return require_text(value, "Informe o nome (mínimo de 2 caracteres).", min_length=2)

    @field_validator("email", mode="after")
    @classmethod
    def lower_email(cls, value: str) -> str:
        return _normalize_email(value)

    @field_validator("password")
    @classmethod
    def bcrypt_limit(cls, value: str) -> str:
        # bcrypt considera apenas os primeiros 72 bytes; acentos ocupam 2 bytes.
        if len(value.encode("utf-8")) > 72:
            raise ValueError("A senha deve ter no máximo 72 bytes.")
        return value


class UserLogin(BaseModel):
    email: EmailStr = Field(examples=["dono@example.com"])
    password: str = Field(min_length=1, max_length=72, examples=["emprestaai123"])

    @field_validator("email", mode="after")
    @classmethod
    def lower_email(cls, value: str) -> str:
        return _normalize_email(value)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    reminders_enabled: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int = Field(description="Validade do token em segundos.")
    user: UserResponse
