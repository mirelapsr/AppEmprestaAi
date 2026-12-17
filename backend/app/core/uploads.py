"""Upload seguro de fotos de objetos, guardadas no banco.

As fotos ficam na tabela `item_photos`, e não no disco do servidor da API: em
hospedagens como o Render o disco é apagado a cada deploy/reinício e as fotos
sumiam. A API continua servindo cada foto em `/uploads/items/<nome>` (ver
app.main), então `Item.photo_url` e o frontend não mudam.

Defesas:
  * Tipo validado duas vezes: o Content-Type declarado precisa ser permitido E
    os primeiros bytes do arquivo precisam ser de JPEG, PNG ou WebP (o
    cabeçalho enviado pelo navegador é só uma dica e pode ser falsificado).
    O tipo gravado e servido é o detectado pelos bytes.
  * Tamanho máximo verificado durante a leitura (não confia no Content-Length).
  * O nome do arquivo enviado é descartado: a foto recebe o nome
    <uuid4>.<extensão do tipo detectado>, sem qualquer parte vinda do cliente.
  * Gravação, troca e remoção acontecem na mesma transação que altera o objeto:
    não sobra foto órfã nem objeto apontando para foto inexistente.
  * Servida com `X-Content-Type-Options: nosniff` e CSP restritiva (ver app.main).
"""

import re
import uuid
from typing import BinaryIO

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ValidationRuleError
from app.models import ItemPhoto

PUBLIC_PREFIX = "/uploads/items/"
ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
_NAME_RE = re.compile(r"[0-9a-f]{32}\.(?:jpg|png|webp)")
_CHUNK = 64 * 1024


def max_photo_bytes() -> int:
    return settings.MAX_UPLOAD_MB * 1024 * 1024


def photo_name(url: str | None) -> str | None:
    """Nome da foto se `url` for um caminho gerado por este módulo; senão None."""
    if not url or not url.startswith(PUBLIC_PREFIX):
        return None
    name = url[len(PUBLIC_PREFIX):]
    return name if _NAME_RE.fullmatch(name) else None


def is_local_photo(url: str | None) -> bool:
    """Caminho gerado por este módulo (nunca um caminho arbitrário)."""
    return photo_name(url) is not None


def sniff_image_type(head: bytes) -> str | None:
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


def read_photo(stream: BinaryIO, declared_type: str | None) -> tuple[str, bytes]:
    """Lê e valida a imagem enviada; devolve (tipo detectado, bytes)."""
    declared = (declared_type or "").split(";")[0].strip().lower()
    if declared not in ALLOWED_TYPES:
        raise ValidationRuleError("Formato não permitido. Envie uma imagem JPEG, PNG ou WebP.")

    limit = max_photo_bytes()
    head = stream.read(_CHUNK)
    if not head:
        raise ValidationRuleError("O arquivo enviado está vazio.")
    detected = sniff_image_type(head)
    if detected is None:
        raise ValidationRuleError("O arquivo não é uma imagem JPEG, PNG ou WebP válida.")

    chunks = [head]
    size = len(head)
    while chunk := stream.read(_CHUNK):
        size += len(chunk)
        if size > limit:
            raise ValidationRuleError(f"A imagem ultrapassa o limite de {settings.MAX_UPLOAD_MB} MB.")
        chunks.append(chunk)
    if size > limit:
        raise ValidationRuleError(f"A imagem ultrapassa o limite de {settings.MAX_UPLOAD_MB} MB.")
    return detected, b"".join(chunks)


def add_item_photo(db: Session, item_id: int, stream: BinaryIO, declared_type: str | None) -> str:
    """Valida a imagem e a adiciona à sessão (sem commit); devolve o caminho público."""
    content_type, data = read_photo(stream, declared_type)
    name = f"{uuid.uuid4().hex}{ALLOWED_TYPES[content_type]}"
    db.add(ItemPhoto(name=name, item_id=item_id, content_type=content_type, data=data))
    return PUBLIC_PREFIX + name


def delete_local_photo(db: Session, url: str | None) -> None:
    """Marca para remoção (sem commit) a foto enviada; ignora URLs externas."""
    name = photo_name(url)
    if name is not None:
        db.execute(delete(ItemPhoto).where(ItemPhoto.name == name))


def get_photo(db: Session, name: str) -> ItemPhoto | None:
    if not _NAME_RE.fullmatch(name):
        return None
    return db.scalar(select(ItemPhoto).where(ItemPhoto.name == name))
