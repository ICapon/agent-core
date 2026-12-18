"""Extractor de imágenes (jpeg/png/webp): una sección `image` transcrita con el `VisionOcr` inyectado."""
from __future__ import annotations

import io

from PIL import Image, UnidentifiedImageError

from agent_core.documents.extractors._common import ExtractionLimits, finalize
from agent_core.documents.types import (
    CorruptFile,
    ExtractedDocument,
    ExtractedSection,
    NeedsOcr,
    TooLarge,
    VisionOcr,
)

MAX_PIXELS = 100_000_000  # protege contra "decompression bombs" de imagen antes de enviar a visión
_PIL_FORMAT_TO_MIME = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def sniff_image_mime(data: bytes) -> str | None:
    """Detecta jpeg/png/webp por magic bytes (sin decodificar)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def validate_image(data: bytes, declared_mime: str) -> str:
    """Comprueba que los bytes son realmente la imagen declarada y de tamaño razonable; devuelve el MIME."""
    sniffed = sniff_image_mime(data)
    if sniffed is None or sniffed != declared_mime:
        raise CorruptFile("El contenido no coincide con el tipo de imagen declarado")
    try:
        with Image.open(io.BytesIO(data)) as img:
            width, height = img.size
            fmt = img.format
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise CorruptFile("No se pudo leer la imagen") from exc
    if _PIL_FORMAT_TO_MIME.get(fmt or "") != declared_mime:
        raise CorruptFile("El formato de la imagen no coincide con el declarado")
    if width * height > MAX_PIXELS:
        raise TooLarge("La imagen tiene demasiados píxeles")
    return sniffed


async def extract_image(
    data: bytes, mime: str, limits: ExtractionLimits, vision: VisionOcr | None
) -> ExtractedDocument:
    import asyncio

    detected = await asyncio.to_thread(validate_image, data, mime)
    if vision is None:
        raise NeedsOcr("Las imágenes requieren transcripción con visión")
    text = (await vision.transcribe(data, detected)).strip()
    section = ExtractedSection(index=0, kind="image", label="Imagen", text=text, ocr_used=True)
    return finalize(
        mime, [section], metadata={"image_count": 1}, warnings=[], max_chars_total=limits.max_chars_total, ocr_used=True
    )
