"""Utilidades compartidas por los extractores (límites, markdown, tope de caracteres)."""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from agent_core.core.config import get_settings
from agent_core.documents.types import ExtractedDocument, ExtractedSection


class ExtractionLimits(BaseModel):
    max_bytes: int = 26_214_400  # 25 MiB (duro: TooLarge)
    max_uncompressed_bytes: int = 209_715_200  # 200 MiB, OOXML (duro: TooLarge)
    max_pages: int = 200  # PDF: más páginas se omiten (warning pages_truncated)
    max_sheets: int = 30  # xlsx
    max_rows_per_sheet: int = 5_000  # filas leídas por hoja (resto: truncated + rows_truncated)
    max_cols_per_sheet: int = 100
    max_chars_total: int = 1_000_000  # tope de texto total (warning chars_truncated)
    ocr_max_pages: int = 20  # páginas/imágenes que se mandan a visión (costo)

    @classmethod
    def from_settings(cls) -> ExtractionLimits:
        s = get_settings()
        return cls(
            max_uncompressed_bytes=s.documents_max_uncompressed_bytes,
            max_pages=s.documents_max_pages,
            max_sheets=s.documents_max_sheets,
            max_rows_per_sheet=s.documents_max_rows_per_sheet,
            max_cols_per_sheet=s.documents_max_cols_per_sheet,
            max_chars_total=s.documents_max_chars_total,
            ocr_max_pages=s.documents_ocr_max_pages,
        )


# Tamaño de bloque por defecto de las secciones de texto libre (docx/txt).
SECTION_TARGET_CHARS = 3_000


def md_cell(value: object) -> str:
    """Celda segura para tabla markdown: sin saltos de línea ni pipes sueltos."""
    if value is None:
        return ""
    text = str(value).replace("\r", " ").replace("\n", " ").replace("|", "\\|")
    return " ".join(text.split())


def md_row(cells: list[Any]) -> str:
    return "| " + " | ".join(md_cell(c) for c in cells) + " |"


def md_table(rows: list[list[Any]]) -> str:
    """Tabla markdown; la primera fila es la cabecera."""
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    norm = [list(r) + [""] * (width - len(r)) for r in rows]
    lines = [md_row(norm[0]), "| " + " | ".join("---" for _ in range(width)) + " |"]
    lines.extend(md_row(r) for r in norm[1:])
    return "\n".join(lines)


def split_text(text: str, target: int = SECTION_TARGET_CHARS) -> list[str]:
    """Divide en bloques de ~`target` caracteres cortando en párrafo; si un párrafo no cabe, en línea y luego en espacio."""
    paragraphs = [p.strip() for p in text.replace("\r\n", "\n").replace("\r", "\n").split("\n\n")]
    blocks: list[str] = []
    cur = ""
    for para in paragraphs:
        if not para:
            continue
        for piece in _break_long(para, target):
            if cur and len(cur) + 2 + len(piece) > target:
                blocks.append(cur)
                cur = piece
            else:
                cur = f"{cur}\n\n{piece}" if cur else piece
    if cur:
        blocks.append(cur)
    return blocks


def _break_long(para: str, target: int) -> list[str]:
    if len(para) <= target:
        return [para]
    out: list[str] = []
    cur = ""
    for line in para.split("\n"):
        while len(line) > target:
            cut = line.rfind(" ", 0, target)
            cut = cut if cut > target // 2 else target
            if cur:
                out.append(cur)
                cur = ""
            out.append(line[:cut].strip())
            line = line[cut:].strip()
        if cur and len(cur) + 1 + len(line) > target:
            out.append(cur)
            cur = line
        else:
            cur = f"{cur}\n{line}" if cur else line
    if cur:
        out.append(cur)
    return [o for o in out if o]


def finalize(
    mime: str,
    sections: list[ExtractedSection],
    *,
    metadata: dict[str, Any],
    warnings: list[str],
    max_chars_total: int,
    ocr_used: bool = False,
) -> ExtractedDocument:
    """Aplica el tope global de caracteres, reindexa y calcula banderas agregadas."""
    kept: list[ExtractedSection] = []
    total = 0
    chars_truncated = False
    for sec in sections:
        remaining = max_chars_total - total
        if remaining <= 0:
            chars_truncated = True
            break
        if len(sec.text) > remaining:
            sec = sec.model_copy(update={"text": sec.text[:remaining], "markdown": None, "truncated": True})
            chars_truncated = True
        total += len(sec.text)
        kept.append(sec)
    kept = [s.model_copy(update={"index": i}) for i, s in enumerate(kept)]
    warns = list(dict.fromkeys(warnings))
    if chars_truncated and "chars_truncated" not in warns:
        warns.append("chars_truncated")
    if kept and all(not s.text.strip() for s in kept) and "empty_sections" not in warns:
        warns.append("empty_sections")
    truncated = (
        chars_truncated
        or any(s.truncated for s in kept)
        or any(w in warns for w in ("pages_truncated", "rows_truncated", "sheets_truncated", "ocr_partial"))
    )
    return ExtractedDocument(
        mime=mime,
        sections=kept,
        metadata={k: v for k, v in metadata.items() if v not in (None, "")},
        warnings=warns,
        truncated=truncated,
        ocr_used=ocr_used or any(s.ocr_used for s in kept),
        char_count=sum(len(s.text) for s in kept),
    )
