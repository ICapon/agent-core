"""Extractor `.xls` (Excel 97-2003, contenedor OLE2/BIFF; KAN-324): una sección `sheet` por hoja con las mismas reglas que xlsx.

Seguridad: `xlrd` 2.x solo lee valores (nunca evalúa fórmulas ni macros ni sigue enlaces); `olefile` inspecciona el directorio
del contenedor y los libros con storages de macros (`_VBA_PROJECT_CUR`, `VBA`, `Macros`) se rechazan con `UnsupportedFormat`.
Libros cifrados (RC4) o corruptos -> `CorruptFile`. No se registra texto del documento.
"""
from __future__ import annotations

import io
import math
from collections.abc import Iterator
from typing import Any

import olefile  # type: ignore[import-untyped]
import xlrd  # type: ignore[import-untyped]

from agent_core.documents.extractors._common import ExtractionLimits, finalize
from agent_core.documents.extractors.spreadsheet import build_sheet_section
from agent_core.documents.types import CorruptFile, ExtractedDocument, ExtractedSection, UnsupportedFormat

MACRO_STORAGES = frozenset({"_vba_project_cur", "vba", "macros"})
WORKBOOK_STREAMS = frozenset({"workbook", "book"})
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_MAX_EXACT_INT = 1e15


def _check_container(data: bytes) -> None:
    """Valida que sea un libro OLE2 sin macros; lanza `CorruptFile` / `UnsupportedFormat`."""
    # No usar `olefile.isOleFile(bytes)`: con datos cortos lo trata como nombre de archivo (ValueError con NUL).
    if not data.startswith(OLE_MAGIC):
        raise CorruptFile("El archivo no es un libro de Excel 97-2003 válido")
    try:
        with olefile.OleFileIO(io.BytesIO(data)) as ole:
            paths = ole.listdir(streams=True, storages=True)
    except Exception as exc:
        raise CorruptFile("El contenedor del libro de Excel está dañado") from exc
    names = {part.lower() for path in paths for part in path}
    if names & MACRO_STORAGES:
        raise UnsupportedFormat("Los archivos con macros no están soportados")
    if not names & WORKBOOK_STREAMS:
        raise UnsupportedFormat("El contenedor OLE2 no es un libro de Excel")


def _cell_value(cell: Any, datemode: int) -> Any:
    ctype, value = cell.ctype, cell.value
    if ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
        return None
    if ctype == xlrd.XL_CELL_DATE:
        try:
            moment = xlrd.xldate_as_datetime(value, datemode)
        except (xlrd.xldate.XLDateError, OverflowError, ValueError):
            return str(value)
        return moment.time() if value < 1 else moment  # solo hora (0 <= v < 1) o fecha / fecha-hora
    if ctype == xlrd.XL_CELL_BOOLEAN:
        return "TRUE" if value else "FALSE"
    if ctype == xlrd.XL_CELL_ERROR:
        return xlrd.error_text_from_code.get(value, "#ERROR")
    if ctype == xlrd.XL_CELL_NUMBER and isinstance(value, float):
        if not math.isfinite(value):  # NaN/inf: texto estable
            return str(value)
        if abs(value) >= _MAX_EXACT_INT:
            return f"{value:.15g}"
    return value


def _rows(sheet: Any, datemode: int, max_cols: int) -> Iterator[list[Any]]:
    for r in range(sheet.nrows):
        yield [_cell_value(c, datemode) for c in sheet.row(r)[:max_cols]]


def extract_xls(data: bytes, mime: str, limits: ExtractionLimits) -> ExtractedDocument:
    _check_container(data)
    try:
        wb = xlrd.open_workbook(file_contents=data, on_demand=True, formatting_info=False, ragged_rows=True)
    except Exception as exc:  # XLRDError (incl. libro cifrado), CompDocError, struct.error, etc.
        raise CorruptFile("No se pudo abrir el libro de Excel (¿cifrado o dañado?)") from exc
    warnings: list[str] = []
    sections: list[ExtractedSection] = []
    try:
        names = list(wb.sheet_names())
        if len(names) > limits.max_sheets:
            warnings.append("sheets_truncated")
        for i, name in enumerate(names[: limits.max_sheets]):
            try:
                sheet = wb.sheet_by_index(i)
                declared = sheet.nrows
                sec = build_sheet_section(
                    i,
                    name,
                    _rows(sheet, wb.datemode, limits.max_cols_per_sheet),
                    limits,
                    total_rows=lambda read, d=declared: d if d and d > read else None,  # type: ignore[misc]
                )
                wb.unload_sheet(i)
            except Exception as exc:
                raise CorruptFile(f"No se pudo leer la hoja {name!r}") from exc
            if not sec.text:
                warnings.append("empty_sections")
            if sec.truncated:
                warnings.append("rows_truncated")
            sections.append(sec)
    finally:
        wb.release_resources()
    metadata = {"sheet_count": len(names), "biff_version": getattr(wb, "biff_version", None)}
    return finalize(mime, sections, metadata=metadata, warnings=warnings, max_chars_total=limits.max_chars_total)
