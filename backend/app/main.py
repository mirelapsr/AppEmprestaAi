"""Ponto de entrada da API.  Executar a partir de backend/:

    uvicorn app.main:app --reload
"""

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api import auth, contacts, history_reminders, items, loans
from app.core.config import settings
from app.core.database import engine
from app.core.errors import register_exception_handlers
from app.core.uploads import items_dir

app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    description="API do Empresta Aí — controle de empréstimos de objetos pessoais.",
)

# Ordem importa: os handlers/middleware de erro precisam ficar DENTRO do CORS,
# para que respostas de erro (4xx/5xx) também levem Access-Control-Allow-Origin.
register_exception_handlers(app)

@app.middleware("http")
async def harden_uploads(request: Request, call_next):
    """Arquivos enviados são servidos só como imagem: sem sniffing de tipo e sem
    executar nada (CSP), mesmo que alguém consiga gravar conteúdo malicioso."""
    response = await call_next(request)
    if request.url.path.startswith("/uploads/"):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"  # nome único (UUID)
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["Infra"], summary="Healthcheck da API e do banco")
def health() -> JSONResponse:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        database = "ok"
    except Exception:  # noqa: BLE001 — healthcheck não deve derrubar a API
        database = "indisponível"

    healthy = database == "ok"
    return JSONResponse(
        status_code=status.HTTP_200_OK if healthy else status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"status": "ok" if healthy else "degradado", "database": database},
    )


@app.get("/config", tags=["Infra"], summary="Configuração pública para o frontend")
def public_config() -> dict[str, bool]:
    """O frontend esconde o controle de data simulada quando `demo_mode` é falso."""
    return {"demo_mode": settings.DEMO_MODE}


# Fotos de objetos: backend/uploads/items/<uuid>.<ext> → /uploads/items/<uuid>.<ext>
items_dir()  # garante a pasta antes de montar
app.mount("/uploads", StaticFiles(directory=settings.upload_path, check_dir=True), name="uploads")

app.include_router(auth.router)
app.include_router(items.router)
app.include_router(contacts.router)
app.include_router(loans.router)
app.include_router(history_reminders.router)
