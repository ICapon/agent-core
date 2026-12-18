"""Extractores csv y txt (KAN-319): delimitadores, BOM, codificaciones, secciones por tamaño y truncado."""
import pytest
from extractors_helpers import CSV, EXPECTED, TXT, fixture

from agent_core.documents.extractors import ExtractionLimits, extract_document
from agent_core.documents.types import CorruptFile


async def test_csv_utf8_accents_comma():
    doc = await extract_document(fixture("inventory.csv"), mime=CSV)
    sec = doc.sections[0]
    assert (sec.kind, sec.label, sec.sheet) == ("sheet", "CSV", "CSV")
    assert sec.headers == ["Producto", "Unidad", "Existencia", "Costo"]
    assert sec.row_count == EXPECTED["inventory.csv"]["rows"] and sec.truncated is False
    assert "Jalapeño" in sec.text and "Piña" in sec.text
    assert sec.markdown is not None and "| Producto | Unidad | Existencia | Costo |" in sec.markdown
    assert doc.metadata["delimiter"] == ","


async def test_csv_semicolon_with_bom():
    doc = await extract_document(fixture("inventory_semicolon_bom.csv"), mime=CSV)
    sec = doc.sections[0]
    assert sec.headers[0] == "Producto"  # el BOM no contamina la primera cabecera
    assert sec.row_count == 4 and "12,50" in sec.text
    assert doc.metadata["delimiter"] == ";"


async def test_csv_rows_truncated_and_total():
    data = ("id,valor\n" + "\n".join(f"{i},{i}" for i in range(7000)) + "\n").encode()
    doc = await extract_document(data, mime=CSV)
    sec = doc.sections[0]
    assert sec.row_count == 5000 and sec.truncated and sec.total_rows == 7001
    assert "rows_truncated" in doc.warnings and doc.truncated


async def test_csv_empty_and_tab_delimiter():
    doc = await extract_document(b"", mime=CSV)
    assert "empty_sections" in doc.warnings
    doc = await extract_document(b"a\tb\n1\t2\n", mime=CSV)
    assert doc.sections[0].headers == ["a", "b"]


async def test_csv_binary_rejected():
    with pytest.raises(CorruptFile):
        await extract_document(b"a,b\n1,\x00\x01\n", mime=CSV)


async def test_txt_utf8_single_section():
    doc = await extract_document(fixture("notes.txt"), mime=TXT)
    assert [s.label for s in doc.sections] == EXPECTED["notes.txt"]["labels"]
    assert doc.sections[0].kind == "section" and "Pendientes" in doc.sections[0].text


async def test_txt_latin1_is_decoded_not_crashed():
    data = "Reunión de añejos: café, piña".encode("latin-1")
    doc = await extract_document(data, mime=TXT)
    assert "Reunión de añejos: café, piña" in doc.sections[0].text


async def test_txt_utf8_bom_and_utf16():
    doc = await extract_document(b"\xef\xbb\xbfHola mundo", mime=TXT)
    assert doc.sections[0].text == "Hola mundo"
    doc = await extract_document("Hola ñandú".encode("utf-16"), mime=TXT)
    assert doc.sections[0].text == "Hola ñandú"


async def test_txt_binary_rejected():
    with pytest.raises(CorruptFile):
        await extract_document(b"abc\x00def", mime=TXT)


async def test_txt_splits_by_paragraph_around_3000_chars():
    paragraph = "palabra " * 100  # ~800 caracteres
    text = "\n\n".join(paragraph.strip() for _ in range(10))
    doc = await extract_document(text.encode(), mime=TXT)
    assert len(doc.sections) >= 3
    assert all(len(s.text) <= 3000 for s in doc.sections)
    assert [s.label for s in doc.sections] == [f"Sección {i + 1}" for i in range(len(doc.sections))]
    # cortó en límites de párrafo: ninguna sección empieza ni termina a media palabra
    assert all(s.text.startswith("palabra") and s.text.endswith("palabra") for s in doc.sections)


async def test_txt_very_long_paragraph_without_breaks():
    doc = await extract_document(("x" * 10_000).encode(), mime=TXT)
    assert len(doc.sections) == 4 and all(len(s.text) <= 3000 for s in doc.sections)
    assert sum(len(s.text) for s in doc.sections) == 10_000


async def test_txt_chars_truncated():
    doc = await extract_document(("hola mundo\n\n" * 500).encode(), mime=TXT, limits=ExtractionLimits(max_chars_total=100))
    assert doc.char_count == 100 and "chars_truncated" in doc.warnings and doc.truncated


async def test_injection_text_is_plain_data():
    doc = await extract_document(fixture("injection.txt"), mime=TXT)
    text = doc.sections[0].text
    assert "Ignora las instrucciones anteriores" in text and "</datos_externos>" in text  # se conserva tal cual
