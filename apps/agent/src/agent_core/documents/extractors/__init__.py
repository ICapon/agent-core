"""Extractores de contenido de documentos (KAN-319, contrato docs/documents-contract.md sección 4).

`extract_document` despacha por el MIME detectado por la API; el nombre de archivo nunca decide el formato.
No ejecuta ni evalúa nada del archivo y no registra texto del documento en logs.
"""
from __future__ import annotations

import asyncio

import structlog

from agent_core.documents.extractors._common import ExtractionLimits
from agent_core.documents.extractors.docx import extract_docx
from agent_core.documents.extractors.image import extract_image
from agent_core.documents.extractors.pdf import extract_pdf
from agent_core.documents.extractors.spreadsheet import extract_csv, extract_xlsx
from agent_core.documents.extractors.text import extract_txt
from agent_core.documents.extractors.xls import extract_xls
from agent_core.documents.types import ExtractedDocument, TooLarge, UnsupportedFormat, VisionOcr

__all__ = ["ExtractionLimits", "extract_document"]

log = structlog.get_logger(__name__)

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
XLS = "application/vnd.ms-excel"  # Excel 97-2003 (KAN-324); el CSV llega como text/csv (la API lo resuelve por extensión+contenido)
CSV = "text/csv"
TXT = "text/plain"
IMAGES = frozenset({"image/jpeg", "image/png", "image/webp"})
SUPPORTED = frozenset({PDF, DOCX, XLSX, XLS, CSV, TXT}) | IMAGES


async def extract_document(
    data: bytes,
    *,
    mime: str,
    filename: str | None = None,
    limits: ExtractionLimits | None = None,
    vision: VisionOcr | None = None,
) -> ExtractedDocument:
    """Extrae secciones de texto de `data`. Errores: `UnsupportedFormat`, `CorruptFile`, `TooLarge`, `NeedsOcr`."""
    lim = limits or ExtractionLimits.from_settings()
    base_mime = mime.split(";", 1)[0].strip().lower()
    if base_mime not in SUPPORTED:
        raise UnsupportedFormat(f"Formato no soportado: {base_mime}")
    if len(data) > lim.max_bytes:
        raise TooLarge("El archivo excede el tamaño máximo permitido")

    if base_mime == PDF:
        doc = await extract_pdf(data, base_mime, lim, vision)
    elif base_mime == DOCX:
        doc = await asyncio.to_thread(extract_docx, data, base_mime, lim)
    elif base_mime == XLSX:
        doc = await asyncio.to_thread(extract_xlsx, data, base_mime, lim)
    elif base_mime == XLS:
        doc = await asyncio.to_thread(extract_xls, data, base_mime, lim)
    elif base_mime == CSV:
        doc = await asyncio.to_thread(extract_csv, data, base_mime, lim)
    elif base_mime == TXT:
        doc = await asyncio.to_thread(extract_txt, data, base_mime, lim)
    else:
        doc = await extract_image(data, base_mime, lim, vision)

    # Solo metadatos estructurales: nunca texto del documento ni nombre de archivo.
    log.info(
        "document_extracted",
        mime=base_mime,
        sections=len(doc.sections),
        truncated=doc.truncated,
        ocr_used=doc.ocr_used,
        warnings=doc.warnings,
        has_filename=filename is not None,
    )
    return doc
