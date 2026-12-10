"""Engine, sessão e Base declarativa do SQLAlchemy 2.0 para PostgreSQL."""

from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

engine = create_engine(
    settings.DATABASE_URL,
    pool_pre_ping=True,  # descarta conexões quebradas (ex.: Postgres reiniciado)
    # Todas as sessões usam o fuso oficial do negócio; as funções do schema
    # (ea_today, ea_deadline) já fixam America/Sao_Paulo, isto vale para o resto.
    connect_args={"options": f"-c timezone={settings.TZ}"},
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    """Base dos modelos ORM. O schema é versionado em database/schema.sql,
    portanto não usamos Base.metadata.create_all()."""


def get_db() -> Generator[Session, None, None]:
    """Dependência FastAPI: abre uma sessão por requisição e garante o fechamento."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
