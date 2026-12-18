"""Extractores xlsx y csv: una sección `sheet` por hoja con markdown (cabecera + filas) y topes de filas/columnas/hojas.

Seguridad: openpyxl con `read_only=True` y `data_only=True` (solo valores cacheados, nunca se evalúan fórmulas);
los xlsx con macros se rechazan en `check_ooxml`; no se siguen enlaces externos.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
from collections.abc import Callable, Iterable
from typing import Any

from openpyxl import load_workbook  # type: ignore[import-untyped]

from agent_core.documents.extractors._common import ExtractionLimits, finalize, md_table
from agent_core.documents.extractors.ooxml import check_ooxml
from agent_core.documents.extractors.text import decode_text
from agent_core.documents.types import CorruptFile, ExtractedDocument, ExtractedSection


def _fmt(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, dt.datetime):
        return value.date().isoformat() if value.time() == dt.time(0) else value.isoformat(sep=" ")
    if isinstance(value, dt.date | dt.time):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return " ".join(str(value).split())


def _clean_row(row: Iterable[Any], max_cols: int) -> list[str]:
    cells = [_fmt(c) for c in list(row)[:max_cols]]
    while cells and not cells[-1]:
        cells.pop()
    return cells


def build_sheet_section(
    index: int,
    name: str,
    rows: Iterable[Iterable[Any]],
    limits: ExtractionLimits,
    *,
    total_rows: Callable[[int], int | None],
) -> ExtractedSection:
    """Lee hasta `max_rows_per_sheet` filas no vacías (la primera es la cabecera).

    `total_rows(read)` devuelve el total declarado cuando hubo truncado (puede ser None si no se conoce).
    """
    kept: list[list[str]] = []
    truncated = False
    for raw in rows:
        cells = _clean_row(raw, limits.max_cols_per_sheet)
        if not cells:
            continue
        if len(kept) >= limits.max_rows_per_sheet:
            truncated = True
            break
        kept.append(cells)
    headers = kept[0] if kept else []
    text = "\n".join(" | ".join(r) for r in kept)
    return ExtractedSection(
        index=index,
        kind="sheet",
        label=name[:200] or f"Hoja {index + 1}",
        sheet=name[:200] or None,
        text=text,
        markdown=md_table(kept) if kept else None,
        headers=headers,
        row_count=len(kept),
        total_rows=(total_rows(len(kept)) if truncated else len(kept)),
        truncated=truncated,
    )


def extract_xlsx(data: bytes, mime: str, limits: ExtractionLimits) -> ExtractedDocument:
    check_ooxml(data, limits, "xl/workbook.xml")
    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise CorruptFile("No se pudo abrir el libro de Excel") from exc
    warnings: list[str] = []
    sections: list[ExtractedSection] = []
    try:
        names = list(wb.sheetnames)
        if len(names) > limits.max_sheets:
            warnings.append("sheets_truncated")
        for i, name in enumerate(names[: limits.max_sheets]):
            ws = wb[name]
            try:
                declared = ws.max_row

                sec = build_sheet_section(
                    i,
                    name,
                    ws.iter_rows(values_only=True),
                    limits,
                    total_rows=lambda read, d=declared: d if d and d > read else None,  # type: ignore[misc]
                )
            except Exception as exc:
                raise CorruptFile(f"No se pudo leer la hoja {name!r}") from exc
            if not sec.text:
                warnings.append("empty_sections")
            if sec.truncated:
                warnings.append("rows_truncated")
            sections.append(sec)
    finally:
        wb.close()
    metadata = {
        "sheet_count": len(names),
        "title": getattr(wb.properties, "title", None),
        "author": getattr(wb.properties, "creator", None),
    }
    return finalize(mime, sections, metadata=metadata, warnings=warnings, max_chars_total=limits.max_chars_total)


def _sniff_dialect(sample: str) -> type[csv.Dialect] | csv.Dialect:
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        return csv.excel


def extract_csv(data: bytes, mime: str, limits: ExtractionLimits) -> ExtractedDocument:
    text = decode_text(data)
    dialect = _sniff_dialect(text[:8192])
    reader = csv.reader(io.StringIO(text, newline=""), dialect)
    warnings: list[str] = []

    def remaining_total(read: int) -> int | None:
        # Al truncar, la fila que cortó ya se consumió (+1); se cuentan las no vacías restantes
        # (lectura barata: el archivo ya está acotado por max_bytes).
        return read + 1 + sum(1 for r in reader if any(c.strip() for c in r))

    try:
        sec = build_sheet_section(0, "CSV", reader, limits, total_rows=remaining_total)
    except csv.Error as exc:
        raise CorruptFile("El CSV no se pudo interpretar") from exc
    if not sec.text:
        warnings.append("empty_sections")
    if sec.truncated:
        warnings.append("rows_truncated")
    metadata = {"delimiter": getattr(dialect, "delimiter", ","), "sheet_count": 1}
    return finalize(mime, [sec], metadata=metadata, warnings=warnings, max_chars_total=limits.max_chars_total)
