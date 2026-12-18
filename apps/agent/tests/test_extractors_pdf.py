"""Extractor de PDF (KAN-319): texto, tablas, truncado, escaneados con visión falsa, cifrado y corrupto."""
import pytest
from extractors_helpers import EXPECTED, PDF, FakeVision, fixture, load_generate

from agent_core.documents.extractors import ExtractionLimits, extract_document
from agent_core.documents.types import CorruptFile, NeedsOcr, TooLarge


async def test_invoice_text_and_table():
    doc = await extract_document(fixture("invoice_text.pdf"), mime=PDF, filename="invoice_text.pdf")
    exp = EXPECTED["invoice_text.pdf"]
    assert [s.label for s in doc.sections] == exp["labels"]
    assert [s.page for s in doc.sections] == [1, 2]
    assert all(s.kind == "page" for s in doc.sections)
    assert "FACTURA A-1042" in doc.sections[0].text and "1884.00" in doc.sections[0].text
    # pdfplumber detecta la tabla con rejilla y la añade en markdown a la página 1
    md = doc.sections[0].markdown
    assert md is not None and "| Concepto | Cantidad | Importe |" in md and "| --- |" in md
    assert doc.sections[1].markdown is None
    assert doc.ocr_used is False and doc.truncated is False and doc.warnings == []
    assert doc.metadata["page_count"] == 2
    assert doc.char_count == sum(len(s.text) for s in doc.sections)


async def test_multipage_pages_are_distinguishable():
    doc = await extract_document(fixture("multipage.pdf"), mime=PDF)
    assert [s.index for s in doc.sections] == [0, 1, 2]
    for page, word in enumerate(["alfa", "bravo", "charlie"], start=1):
        assert word in doc.sections[page - 1].text
        assert doc.sections[page - 1].page == page


async def test_pages_truncated():
    gen = load_generate()
    pdf = gen.build_pdf([gen._page_stream([(72, 720, f"Pagina numero {i + 1} con texto suficiente")]) for i in range(250)])
    doc = await extract_document(pdf, mime=PDF, limits=ExtractionLimits(max_pages=200))
    assert len(doc.sections) == 200
    assert "pages_truncated" in doc.warnings and doc.truncated is True
    assert doc.metadata["page_count"] == 250


async def test_chars_truncated():
    doc = await extract_document(
        fixture("multipage.pdf"), mime=PDF, limits=ExtractionLimits(max_chars_total=40)
    )
    assert "chars_truncated" in doc.warnings and doc.truncated
    assert doc.char_count == 40
    assert doc.sections[-1].truncated is True
    assert [s.index for s in doc.sections] == list(range(len(doc.sections)))


async def test_scanned_pdf_without_vision_needs_ocr():
    with pytest.raises(NeedsOcr) as exc:
        await extract_document(fixture("scan_receipt.pdf"), mime=PDF)
    assert exc.value.code == "needs_ocr"


async def test_scanned_pdf_with_vision():
    vision = FakeVision("TICKET")
    doc = await extract_document(fixture("scan_receipt.pdf"), mime=PDF, vision=vision)
    assert doc.ocr_used is True and doc.sections[0].ocr_used is True
    assert doc.sections[0].text == "TICKET 1" and doc.sections[0].page == 1
    assert len(vision.calls) == 1
    size, mime, hint = vision.calls[0]
    assert mime == "image/jpeg" and size > 1000 and hint is not None and "Página 1" in hint


async def test_scanned_pdf_ocr_partial():
    gen = load_generate()
    from extractors_helpers import fixture as fx

    jpg = fx("receipt.jpg")
    pdf = gen.build_pdf([b"", b"", b""], image_jpeg=(jpg, 320, 480))
    vision = FakeVision()
    doc = await extract_document(pdf, mime=PDF, vision=vision, limits=ExtractionLimits(ocr_max_pages=2))
    assert len(vision.calls) == 2 and len(doc.sections) == 2
    assert "ocr_partial" in doc.warnings and doc.truncated is True


async def test_scanned_pdf_without_images_needs_ocr_even_with_vision():
    gen = load_generate()
    pdf = gen.build_pdf([b""])
    with pytest.raises(NeedsOcr):
        await extract_document(pdf, mime=PDF, vision=FakeVision())


async def test_corrupt_pdf():
    with pytest.raises(CorruptFile) as exc:
        await extract_document(fixture("corrupt.pdf"), mime=PDF)
    assert exc.value.code == "corrupt_file"


async def test_encrypted_pdf():
    with pytest.raises(CorruptFile):
        await extract_document(fixture("encrypted.pdf"), mime=PDF)


async def test_not_a_pdf():
    with pytest.raises(CorruptFile):
        await extract_document(b"MZ\x90\x00 definitely not a pdf", mime=PDF)


async def test_too_large():
    with pytest.raises(TooLarge) as exc:
        await extract_document(fixture("invoice_text.pdf"), mime=PDF, limits=ExtractionLimits(max_bytes=100))
    assert exc.value.code == "too_large"
