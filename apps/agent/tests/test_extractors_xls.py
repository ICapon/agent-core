"""Extractor `.xls` (KAN-324): hojas, fechas, topes, macros, `.doc` rechazado, corrupto y despacho por MIME."""
import datetime as dt

import pytest
from documents_fakes import FakeDocumentsClient, FakeDownloader, FakeIndexer, make_job, result, scripted
from extractors_helpers import CSV, XLS, fixture, load_generate

from agent_core.documents.classifier.fake import KeywordClassifierLLM
from agent_core.documents.extractors import ExtractionLimits, extract_document
from agent_core.documents.integration import load_extractor
from agent_core.documents.types import CorruptFile, TooLarge, UnsupportedFormat
from agent_core.documents.worker import WorkerDeps, run_documents_worker_once

gen = load_generate()


def _xls(*sheets: tuple[str, list[list[object]]]) -> bytes:
    return gen.build_cfb([("Workbook", gen.build_xls_stream(list(sheets)))])


async def test_xls_two_sheets_with_headers_and_dates():
    doc = await extract_document(fixture("sales_report.xls"), mime=XLS)
    ventas, resumen = doc.sections
    assert (ventas.kind, ventas.sheet, ventas.label) == ("sheet", "Ventas", "Ventas")
    assert ventas.headers == ["Fecha", "Plataforma", "Pedidos", "Total"]
    assert ventas.row_count == 31 and ventas.total_rows == 31 and ventas.truncated is False
    assert ventas.markdown is not None and ventas.markdown.startswith("| Fecha | Plataforma | Pedidos | Total |")
    assert "2026-11-01 | Uber Eats | 11 | 1037.5" in ventas.text  # fecha ISO, número sin ceros sobrantes
    assert "2026-11-02 | Rappi | 12 | 1075" in ventas.text  # float entero sin ".0"
    assert resumen.headers == ["Concepto", "Valor"] and resumen.row_count == 3
    assert doc.mime == XLS and doc.metadata["sheet_count"] == 2 and doc.warnings == []


async def test_xls_rows_truncated_with_declared_total():
    rows: list[list[object]] = [["id", "valor"]] + [[i, i * 2] for i in range(300)]
    doc = await extract_document(_xls(("H", rows)), mime=XLS, limits=ExtractionLimits(max_rows_per_sheet=100))
    sec = doc.sections[0]
    assert sec.row_count == 100 and sec.truncated is True and sec.total_rows == 301
    assert "rows_truncated" in doc.warnings and doc.truncated is True


async def test_xls_sheets_and_columns_caps_and_empty_sheet():
    sheets = [("Vacia", [])] + [(f"H{i}", [[f"c{j}" for j in range(12)]]) for i in range(1, 5)]
    doc = await extract_document(_xls(*sheets), mime=XLS, limits=ExtractionLimits(max_sheets=3, max_cols_per_sheet=5))
    assert len(doc.sections) == 3 and "sheets_truncated" in doc.warnings and "empty_sections" in doc.warnings
    assert doc.sections[0].text == "" and doc.sections[0].markdown is None
    assert len(doc.sections[1].headers) == 5 and doc.metadata["sheet_count"] == 5


async def test_xls_chars_total_cap():
    rows: list[list[object]] = [["a", "b"]] + [[f"fila-{i}", "x" * 40] for i in range(200)]
    doc = await extract_document(_xls(("H", rows)), mime=XLS, limits=ExtractionLimits(max_chars_total=500))
    assert "chars_truncated" in doc.warnings and doc.truncated is True


async def test_xls_dates_and_booleans_are_safe():
    sheet = ("H", [["fecha", "ok"], [dt.date(2026, 12, 2), True], [dt.date(1900, 3, 1), False]])
    doc = await extract_document(_xls(sheet), mime=XLS)
    text = doc.sections[0].text
    assert "2026-12-02 | TRUE" in text and "FALSE" in text


async def test_xls_macros_rejected():
    with pytest.raises(UnsupportedFormat):
        await extract_document(fixture("macro.xls"), mime=XLS)


async def test_doc_container_is_not_an_excel_workbook():
    with pytest.raises(UnsupportedFormat):
        await extract_document(fixture("legacy.doc"), mime=XLS)


async def test_xls_corrupt_and_not_ole():
    with pytest.raises(CorruptFile):
        await extract_document(fixture("corrupt.xls"), mime=XLS)
    with pytest.raises(CorruptFile):
        await extract_document(b"esto no es un libro de excel", mime=XLS)
    with pytest.raises(CorruptFile):  # cabecera OLE2 válida pero sin nada más
        await extract_document(fixture("sales_report.xls")[:512], mime=XLS)


async def test_xls_too_large():
    with pytest.raises(TooLarge):
        await extract_document(fixture("sales_report.xls"), mime=XLS, limits=ExtractionLimits(max_bytes=1000))


async def test_csv_declared_as_excel_is_not_an_xls():
    """La API resuelve CSV por extensión+contenido (llega como text/csv); si llegara como excel, no se interpreta como csv."""
    with pytest.raises(CorruptFile):
        await extract_document(b"a,b\n1,2\n", mime=XLS)
    doc = await extract_document(b"a,b\n1,2\n", mime=CSV)
    assert doc.sections[0].headers == ["a", "b"]


async def test_worker_flows_an_xls_end_to_end_with_fakes():
    """Descarga (fake) -> extractor REAL xls -> clasificador por palabras clave -> indexador fake -> acks."""
    job = make_job(content_type=XLS, original_filename="ventas.xls", category=None)
    client = FakeDocumentsClient([job])
    client.add_download(job)
    indexer = FakeIndexer(chunks=2)
    deps = WorkerDeps(
        client=client,
        llm=KeywordClassifierLLM(),
        extractor=load_extractor(),
        indexer=indexer,
        downloader=FakeDownloader(fixture("sales_report.xls")),
    )
    assert await run_documents_worker_once(deps) == 1
    (_, upd), = client.classification_updates
    assert upd.category == "sales_report" and upd.classification_status in ("classified", "needs_review")
    (_, idx), = client.index_updates
    assert idx.index_status == "indexed"
    doc, _meta = indexer.indexed[0][1], indexer.indexed[0][0]
    assert doc.mime == XLS and [s.label for s in doc.sections] == ["Ventas", "Resumen"]


async def test_worker_fails_macro_xls_without_retry():
    job = make_job(content_type=XLS, original_filename="macros.xls")
    client = FakeDocumentsClient([job])
    client.add_download(job)
    deps = WorkerDeps(
        client=client, llm=scripted(result()), extractor=load_extractor(), indexer=FakeIndexer(),
        downloader=FakeDownloader(fixture("macro.xls")),
    )
    await run_documents_worker_once(deps)
    (_, upd), = client.classification_updates
    assert upd.classification_status == "failed" and upd.retryable is False
