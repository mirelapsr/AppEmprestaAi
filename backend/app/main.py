"""Ponto de entrada da API.  Executar a partir de backend/:

    uvicorn app.main:app --reload
"""

from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api import auth, contacts, history_reminders, items, loans
from app.api.deps import DbSession
from app.core.config import settings
from app.core.database import engine
from app.core.errors import register_exception_handlers
from app.core.uploads import get_photo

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
        if response.status_code == status.HTTP_200_OK:
            # Nome único (UUID): a foto nunca muda. Erros (404) não entram em cache.
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers["Cache-Control"] = "no-store"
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


@app.get(
    "/uploads/items/{name}",
    tags=["Objetos"],
    summary="Foto enviada de um objeto",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": {}, "image/png": {}, "image/webp": {}}}, 404: {}},
)
def item_photo(name: str, db: DbSession) -> Response:
    """Fotos enviadas ficam no banco (tabela item_photos), não no disco do servidor,
    para sobreviverem a deploys/reinícios. O nome é um UUID impossível de adivinhar."""
    photo = get_photo(db, name)
    if photo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
    return Response(content=photo.data, media_type=photo.content_type)


app.include_router(auth.router)
app.include_router(items.router)
app.include_router(contacts.router)
app.include_router(loans.router)
app.include_router(history_reminders.router)
