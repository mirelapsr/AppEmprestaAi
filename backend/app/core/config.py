"""Configurações tipadas carregadas de variáveis de ambiente / arquivo .env."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Caminhos absolutos: funcionam independentemente do diretório de onde o uvicorn é chamado.
BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"
# .env.local na raiz do repositório: escrito por `neon deploy` / `neon env pull`
# (DATABASE_URL com pooler, DATABASE_URL_UNPOOLED para migrações). Carregado
# depois de backend/.env, então o banco do Neon prevalece quando o arquivo
# existe. Variáveis de ambiente reais continuam tendo prioridade sobre ambos.
NEON_ENV_FILE = BACKEND_DIR.parent / ".env.local"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(ENV_FILE, NEON_ENV_FILE),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    APP_NAME: str = "Empresta Aí API"

    DATABASE_URL: str
    SECRET_KEY: str = Field(min_length=32)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=1440, gt=0)
    TZ: str = "America/Sao_Paulo"

    # Texto separado por vírgulas no .env; use `settings.cors_origins` como lista.
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000"

    # Fotos enviadas pelo upload: gravadas em <UPLOAD_DIR>/items e servidas em /uploads.
    # Caminho relativo é resolvido a partir de backend/.
    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_MB: int = Field(default=5, ge=1, le=20)

    # Modo de demonstração: libera simular datas FUTURAS (`simulated_date`) para
    # testar atrasos e lembretes. Datas passadas valem sempre (histórico real);
    # desligado, a API só recusa datas posteriores a hoje.
    DEMO_MODE: bool = False

    # Limite de tentativas (em memória, por processo da API).
    LOGIN_MAX_ATTEMPTS: int = Field(default=5, ge=1)     # erros por e-mail + IP...
    LOGIN_LOCK_MINUTES: int = Field(default=15, ge=1)    # ...dentro desta janela
    REGISTER_MAX_PER_HOUR: int = Field(default=10, ge=1)  # cadastros por IP

    @field_validator("DATABASE_URL")
    @classmethod
    def use_psycopg3_driver(cls, value: str) -> str:
        """Aceita 'postgresql://' ou 'postgres://' e força o driver psycopg 3."""
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value[len(prefix):]
        return value

    @property
    def upload_path(self) -> Path:
        path = Path(self.UPLOAD_DIR)
        return path if path.is_absolute() else BACKEND_DIR / path

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
