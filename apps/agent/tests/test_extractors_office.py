"""Extractores docx y xlsx (KAN-319): tablas, hojas, topes, zip bombs, macros y fórmulas."""
import io

import pytest
from extractors_helpers import DOCX, EXPECTED, XLSX, fixture, zip_with
from openpyxl import Workbook

from agent_core.documents.extractors import ExtractionLimits, extract_document
from agent_core.documents.types import CorruptFile, TooLarge, UnsupportedFormat


def _xlsx(build) -> bytes:  # type: ignore[no-untyped-def]
    wb = Workbook()
    build(wb)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def test_docx_paragraphs_and_table_in_order():
    doc = await extract_document(fixture("contract.docx"), mime=DOCX)
    exp = EXPECTED["contract.docx"]
    assert [s.label for s in doc.sections] == exp["labels"]
    assert "vigencia del 2026-01-01" in doc.sections[0].text
    second = doc.sections[1]
    assert "Renta mensual | 25000.00 | MXN" in second.text
    assert second.markdown is not None and "| Concepto | Monto | Moneda |" in second.markdown
    # el párrafo posterior a la tabla conserva el orden
    assert second.text.index("25000.00") < second.text.index("primeros cinco dias")
    assert doc.metadata["title"] == "Contrato de ejemplo" and doc.metadata["table_count"] == 1


async def test_docx_corrupt():
    with pytest.raises(CorruptFile):
        await extract_document(fixture("contract.docx")[:500], mime=DOCX)


async def test_xlsx_two_sheets_with_headers():
    doc = await extract_document(fixture("sales_report.xlsx"), mime=XLSX)
    ventas, resumen = doc.sections
    assert (ventas.kind, ventas.sheet, ventas.label) == ("sheet", "Ventas", "Ventas")
    assert ventas.headers == ["Fecha", "Plataforma", "Pedidos", "Total"]
    assert ventas.row_count == 31 and ventas.total_rows == 31 and ventas.truncated is False
    assert ventas.markdown is not None and ventas.markdown.startswith("| Fecha | Plataforma | Pedidos | Total |")
    assert "2026-11-01 | Uber Eats | 11" in ventas.text
    assert resumen.headers == ["Concepto", "Valor"] and resumen.row_count == 3
    assert doc.metadata["sheet_count"] == 2 and doc.warnings == []


async def test_xlsx_rows_truncated():
    def build(wb):
        ws = wb.active
        ws.append(["id", "valor"])
        for i in range(6000):
            ws.append([i, i * 2])

    doc = await extract_document(_xlsx(build), mime=XLSX)
    sec = doc.sections[0]
    assert sec.row_count == 5000 and sec.truncated is True
    assert sec.total_rows == 6001  # filas totales declaradas por la hoja
    assert "rows_truncated" in doc.warnings and doc.truncated is True


async def test_xlsx_sheets_truncated():
    def build(wb):
        wb.active.title = "H0"
        wb.active.append(["a"])
        for i in range(1, 40):
            wb.create_sheet(f"H{i}").append(["a", i])

    doc = await extract_document(_xlsx(build), mime=XLSX)
    assert len(doc.sections) == 30 and "sheets_truncated" in doc.warnings
    assert doc.metadata["sheet_count"] == 40 and doc.truncated is True


async def test_xlsx_empty_sheet_warning_and_cols_cap():
    def build(wb):
        wb.active.title = "Vacia"
        ws = wb.create_sheet("Ancha")
        ws.append([f"c{i}" for i in range(150)])

    doc = await extract_document(_xlsx(build), mime=XLSX)
    assert "empty_sections" in doc.warnings
    assert doc.sections[0].text == "" and doc.sections[0].markdown is None
    assert len(doc.sections[1].headers) == 100


async def test_xlsx_formulas_are_not_evaluated():
    def build(wb):
        ws = wb.active
        ws.append(["x", "=1+1", '=HYPERLINK("http://evil.example","clic")'])

    doc = await extract_document(_xlsx(build), mime=XLSX)
    # data_only=True: sin valor cacheado la fórmula queda vacía; jamás se calcula ni aparece el texto de la fórmula
    assert "=1+1" not in doc.sections[0].text and "evil.example" not in doc.sections[0].text
    assert " 2" not in doc.sections[0].text


async def test_xlsx_macros_rejected():
    data = zip_with({"[Content_Types].xml": b"<x/>", "xl/workbook.xml": b"<x/>", "xl/vbaProject.bin": b"\x00" * 10})
    with pytest.raises(UnsupportedFormat):
        await extract_document(data, mime=XLSX)


async def test_docx_macros_rejected():
    data = zip_with({"[Content_Types].xml": b"<x/>", "word/document.xml": b"<x/>", "word/vbaProject.bin": b"\x00"})
    with pytest.raises(UnsupportedFormat):
        await extract_document(data, mime=DOCX)


async def test_zip_bomb_by_total_uncompressed():
    data = zip_with({"[Content_Types].xml": b"<x/>", "xl/workbook.xml": b"<x/>", "xl/big.bin": b"\x00" * 5_000_000})
    with pytest.raises(TooLarge) as exc:
        await extract_document(data, mime=XLSX, limits=ExtractionLimits(max_uncompressed_bytes=1_000_000))
    assert exc.value.code == "too_large"


async def test_zip_bomb_by_ratio():
    data = zip_with({"[Content_Types].xml": b"<x/>", "xl/workbook.xml": b"<x/>", "xl/big.bin": b"\x00" * 5_000_000})
    with pytest.raises(TooLarge):  # 5 MB de ceros comprimen > 200:1 aunque estén bajo el tope de 200 MiB
        await extract_document(data, mime=XLSX)


async def test_ooxml_missing_parts_and_garbage():
    with pytest.raises(CorruptFile):
        await extract_document(zip_with({"hola.txt": b"x"}), mime=DOCX)
    with pytest.raises(CorruptFile):
        await extract_document(b"PK\x03\x04 basura que no es un zip", mime=XLSX)
    with pytest.raises(CorruptFile):
        await extract_document(b"%PDF-1.4 no es ooxml", mime=XLSX)
