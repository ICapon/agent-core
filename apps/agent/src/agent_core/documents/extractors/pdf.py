"""Extractor de PDF.

Elección de librerías: `pypdf` para el texto por página (puro Python, rápido, sin dependencias nativas) y
`pdfplumber` solo para tablas, y solo en páginas con texto (es más lento y se acota por `max_pages`).
pypdf no rasteriza: para PDFs sin texto se usa la imagen embebida más grande de cada página.
"""
# pypdf/pdfplumber lanzan tipos de excepción muy variados ante PDFs dañados: se captura amplio a propósito
# (los fallos por página/tabla/imagen son no fatales y no deben registrar contenido del documento).
# ruff: noqa: BLE001, S110, S112
from __future__ import annotations

import asyncio
import io
from dataclasses import dataclass
from typing import Any

from pypdf import PdfReader

from agent_core.documents.extractors._common import ExtractionLimits, finalize, md_table
from agent_core.documents.extractors.image import sniff_image_mime
from agent_core.documents.types import (
    CorruptFile,
    ExtractedDocument,
    ExtractedSection,
    NeedsOcr,
    VisionOcr,
)

MIN_CHARS_PER_PAGE = 20  # promedio por debajo del cual el PDF se considera escaneado


@dataclass
class _PdfState:
    reader: PdfReader
    page_count: int
    texts: list[str]  # texto de las páginas procesadas (<= max_pages)


def _open(data: bytes) -> PdfReader:
    if b"%PDF-" not in data[:1024]:
        raise CorruptFile("El archivo no es un PDF válido")
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            raise CorruptFile("El PDF está cifrado o protegido con contraseña")
        len(reader.pages)  # fuerza la lectura del árbol de páginas
    except CorruptFile:
        raise
    except Exception as exc:  # pypdf lanza PdfReadError, ValueError, RecursionError, etc.
        raise CorruptFile("No se pudo leer el PDF (dañado o truncado)") from exc
    return reader


def _read_texts(data: bytes, limits: ExtractionLimits) -> _PdfState:
    reader = _open(data)
    count = len(reader.pages)
    if count == 0:
        raise CorruptFile("El PDF no contiene páginas")
    texts: list[str] = []
    failures = 0
    for i in range(min(count, limits.max_pages)):
        try:
            texts.append((reader.pages[i].extract_text() or "").strip())
        except Exception:
            failures += 1
            texts.append("")
    if failures and failures == len(texts):
        raise CorruptFile("No se pudo extraer ninguna página del PDF")
    return _PdfState(reader=reader, page_count=count, texts=texts)


def _tables_markdown(data: bytes, page_indexes: list[int]) -> dict[int, str]:
    """Tablas por página en markdown. Los errores de pdfplumber son no fatales (se omiten las tablas)."""
    out: dict[int, str] = {}
    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for i in page_indexes:
                try:
                    tables = pdf.pages[i].extract_tables()
                except Exception:
                    continue
                parts = [md_table([[c or "" for c in row] for row in t if row]) for t in tables if t]
                parts = [p for p in parts if p]
                if parts:
                    out[i] = "\n\n".join(parts)
    except Exception:
        return {}
    return out


def _page_image(reader: PdfReader, index: int) -> tuple[bytes, str] | None:
    """Imagen embebida más grande de la página como (bytes, mime) jpeg/png/webp, o None."""
    try:
        images = list(reader.pages[index].images)
    except Exception:
        return None
    best: tuple[bytes, str] | None = None
    for img in images:
        try:
            raw: bytes = img.data
            mime = sniff_image_mime(raw)
            if mime is None:  # formato interno (flate/ccitt…): se reencoda a PNG con Pillow
                buf = io.BytesIO()
                img.image.convert("RGB").save(buf, format="PNG")  # type: ignore[union-attr]
                raw, mime = buf.getvalue(), "image/png"
        except Exception:
            continue
        if best is None or len(raw) > len(best[0]):
            best = (raw, mime)
    return best


async def extract_pdf(data: bytes, mime: str, limits: ExtractionLimits, vision: VisionOcr | None) -> ExtractedDocument:
    state = await asyncio.to_thread(_read_texts, data, limits)
    warnings: list[str] = []
    processed = len(state.texts)
    if state.page_count > processed:
        warnings.append("pages_truncated")

    metadata: dict[str, Any] = {"page_count": state.page_count}
    try:
        meta = state.reader.metadata
        if meta is not None:
            metadata["title"] = (meta.title or "").strip() or None
            metadata["author"] = (meta.author or "").strip() or None
            created = meta.creation_date
            metadata["created"] = created.isoformat() if created else None
    except Exception:
        pass

    total_chars = sum(len(t) for t in state.texts)
    scanned = total_chars / processed < MIN_CHARS_PER_PAGE
    sections: list[ExtractedSection] = []

    if not scanned:
        text_pages = [i for i, t in enumerate(state.texts) if t]
        tables = await asyncio.to_thread(_tables_markdown, data, text_pages)
        for i, text in enumerate(state.texts):
            if not text:
                continue
            md = f"{text}\n\n{tables[i]}" if i in tables else None
            sections.append(
                ExtractedSection(
                    index=len(sections), kind="page", label=f"Página {i + 1}", page=i + 1, text=text, markdown=md
                )
            )
        if len(sections) < processed:
            warnings.append("empty_sections")
        return finalize(mime, sections, metadata=metadata, warnings=warnings, max_chars_total=limits.max_chars_total)

    # PDF escaneado: transcripción con visión sobre la imagen embebida de cada página.
    if vision is None:
        raise NeedsOcr("El PDF no tiene texto y no hay visión disponible")
    ocr_targets = min(processed, limits.ocr_max_pages)
    if processed > ocr_targets:
        warnings.append("ocr_partial")
    for i in range(ocr_targets):
        found = await asyncio.to_thread(_page_image, state.reader, i)
        if found is None:
            if "ocr_partial" not in warnings:
                warnings.append("ocr_partial")
            continue
        raw, img_mime = found
        text = (await vision.transcribe(raw, img_mime, hint=f"Página {i + 1} de {state.page_count}")).strip()
        sections.append(
            ExtractedSection(
                index=len(sections), kind="page", label=f"Página {i + 1}", page=i + 1, text=text, ocr_used=True
            )
        )
    if not sections:
        raise NeedsOcr("No se encontraron imágenes transcribibles en el PDF")
    return finalize(
        mime, sections, metadata=metadata, warnings=warnings, max_chars_total=limits.max_chars_total, ocr_used=True
    )
