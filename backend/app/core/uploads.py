"""Upload seguro de fotos de objetos.

Defesas:
  * Tipo validado duas vezes: o Content-Type declarado precisa ser permitido E
    os primeiros bytes do arquivo precisam ser de JPEG, PNG ou WebP (o
    cabeçalho enviado pelo navegador é só uma dica e pode ser falsificado).
  * Tamanho máximo verificado durante a leitura (não confia no Content-Length).
  * O nome do arquivo enviado é descartado: o arquivo é salvo como
    <uuid4>.<extensão do tipo detectado>, sem qualquer parte vinda do cliente
    (sem colisões nem path traversal).
  * Gravação atômica (arquivo temporário + rename).
  * Servido em /uploads com `X-Content-Type-Options: nosniff` e CSP restritiva
    (ver app.main).
"""

import os
import re
import uuid
from pathlib import Path
from typing import BinaryIO

from app.core.config import settings
from app.core.errors import ValidationRuleError

PUBLIC_PREFIX = "/uploads/items/"
ALLOWED_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
_LOCAL_PHOTO_RE = re.compile(r"^/uploads/items/[0-9a-f]{32}\.(?:jpg|png|webp)$")
_CHUNK = 64 * 1024


def items_dir() -> Path:
    path = settings.upload_path / "items"
    path.mkdir(parents=True, exist_ok=True)
    return path


def max_photo_bytes() -> int:
    return settings.MAX_UPLOAD_MB * 1024 * 1024


def is_local_photo(url: str | None) -> bool:
    """Caminho gerado por este módulo (nunca um caminho arbitrário)."""
    return bool(url) and bool(_LOCAL_PHOTO_RE.fullmatch(url))


def sniff_image_type(head: bytes) -> str | None:
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


def save_item_photo(stream: BinaryIO, declared_type: str | None) -> str:
    """Valida e grava a imagem; devolve o caminho público (/uploads/items/…)."""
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

    name = f"{uuid.uuid4().hex}{ALLOWED_TYPES[detected]}"
    target = items_dir() / name
    tmp = target.with_suffix(target.suffix + ".part")
    size = 0
    try:
        with open(tmp, "xb") as out:
            chunk = head
            while chunk:
                size += len(chunk)
                if size > limit:
                    raise ValidationRuleError(
                        f"A imagem ultrapassa o limite de {settings.MAX_UPLOAD_MB} MB."
                    )
                out.write(chunk)
                chunk = stream.read(_CHUNK)
        os.replace(tmp, target)
    finally:
        tmp.unlink(missing_ok=True)
    return PUBLIC_PREFIX + name


def delete_local_photo(url: str | None) -> None:
    """Remove do disco uma foto enviada (ignora URLs externas e arquivos ausentes)."""
    if not is_local_photo(url):
        return
    try:
        (items_dir() / url.rsplit("/", 1)[-1]).unlink(missing_ok=True)
    except OSError:
        pass  # arquivo órfão não deve derrubar a operação principal
