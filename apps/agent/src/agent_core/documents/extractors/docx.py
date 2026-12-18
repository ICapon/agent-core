"""Extractor de docx: párrafos y tablas en orden de documento, en secciones por encabezado o ~3 000 caracteres."""
from __future__ import annotations

import io
from typing import Any

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

from agent_core.documents.extractors._common import (
    SECTION_TARGET_CHARS,
    ExtractionLimits,
    finalize,
    md_table,
)
from agent_core.documents.extractors.ooxml import check_ooxml
from agent_core.documents.types import CorruptFile, ExtractedDocument, ExtractedSection


def _is_heading(par: Paragraph) -> bool:
    name = (par.style.name if par.style is not None else "") or ""
    return name.lower().startswith(("heading", "title", "encabezado", "título"))


def _iter_blocks(doc: Any):  # type: ignore[no-untyped-def]
    for child in doc.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            yield Paragraph(child, doc)
        elif tag == "tbl":
            yield Table(child, doc)


def _table_rows(table: Table) -> list[list[str]]:
    rows: list[list[str]] = []
    for row in table.rows:
        cells: list[str] = []
        seen: set[int] = set()
        for cell in row.cells:  # las celdas combinadas repiten el mismo elemento: se omiten duplicados
            if id(cell._tc) in seen:
                continue
            seen.add(id(cell._tc))
            cells.append(" ".join(cell.text.split()))
        rows.append(cells)
    return [r for r in rows if any(c for c in r)]


def extract_docx(data: bytes, mime: str, limits: ExtractionLimits) -> ExtractedDocument:
    check_ooxml(data, limits, "word/document.xml")
    try:
        doc = Document(io.BytesIO(data))
    except Exception as exc:  # python-docx lanza tipos varios ante XML/zip inválido
        raise CorruptFile("No se pudo abrir el documento Word") from exc

    sections: list[ExtractedSection] = []
    texts: list[str] = []
    mds: list[str] = []
    state: dict[str, Any] = {"has_table": False, "label": None, "size": 0}
    table_count = 0

    def flush() -> None:
        if texts:
            idx = len(sections)
            sections.append(
                ExtractedSection(
                    index=idx,
                    kind="section",
                    label=(state["label"] or f"Sección {idx + 1}")[:200],
                    text="\n\n".join(texts),
                    markdown="\n\n".join(mds) if state["has_table"] else None,
                )
            )
        texts.clear()
        mds.clear()
        state.update(has_table=False, label=None, size=0)

    try:
        for block in _iter_blocks(doc):
            if isinstance(block, Paragraph):
                text = block.text.strip()
                if not text:
                    continue
                if _is_heading(block):
                    flush()
                    state["label"] = text
                    texts.append(text)
                    mds.append(f"# {text}")
                    state["size"] += len(text)
                    continue
                texts.append(text)
                mds.append(text)
                state["size"] += len(text)
            else:
                rows = _table_rows(block)
                if not rows:
                    continue
                table_count += 1
                state["has_table"] = True
                texts.append("\n".join(" | ".join(r) for r in rows))
                mds.append(md_table(rows))
                state["size"] += sum(len(c) for r in rows for c in r)
            if state["size"] >= SECTION_TARGET_CHARS:
                flush()
        flush()
    except Exception as exc:
        raise CorruptFile("No se pudo leer el contenido del documento Word") from exc

    core = doc.core_properties
    metadata = {
        "title": core.title or None,
        "author": core.author or None,
        "created": core.created.isoformat() if core.created else None,
        "table_count": table_count,
    }
    return finalize(mime, sections, metadata=metadata, warnings=[], max_chars_total=limits.max_chars_total)
