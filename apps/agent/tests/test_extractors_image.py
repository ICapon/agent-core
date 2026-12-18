"""Extractor de imágenes y despacho por MIME (KAN-319)."""
import pytest
from extractors_helpers import PDF, FakeVision, fixture

from agent_core.documents.extractors import extract_document
from agent_core.documents.types import CorruptFile, NeedsOcr, UnsupportedFormat


@pytest.mark.parametrize(("name", "mime"), [("receipt.jpg", "image/jpeg"), ("receipt.png", "image/png")])
async def test_image_with_vision(name, mime):
    vision = FakeVision("TICKET")
    doc = await extract_document(fixture(name), mime=mime, vision=vision)
    assert len(doc.sections) == 1
    sec = doc.sections[0]
    assert (sec.kind, sec.label, sec.ocr_used, sec.text) == ("image", "Imagen", True, "TICKET 1")
    assert doc.ocr_used is True and doc.mime == mime
    assert vision.calls[0][1] == mime


async def test_image_without_vision_needs_ocr():
    with pytest.raises(NeedsOcr) as exc:
        await extract_document(fixture("receipt.png"), mime="image/png")
    assert exc.value.code == "needs_ocr"


async def test_image_empty_transcription_warns():
    doc = await extract_document(fixture("receipt.png"), mime="image/png", vision=_Empty())
    assert "empty_sections" in doc.warnings and doc.sections[0].text == ""


class _Empty:
    async def transcribe(self, image, mime, *, hint=None):
        return "   "


async def test_image_mime_mismatch_and_garbage():
    with pytest.raises(CorruptFile):
        await extract_document(fixture("receipt.png"), mime="image/jpeg", vision=FakeVision())
    with pytest.raises(CorruptFile):
        await extract_document(b"\xff\xd8\xff basura", mime="image/jpeg", vision=FakeVision())


@pytest.mark.parametrize(
    "mime",
    [
        "application/msword",
        "application/vnd.ms-excel.sheet.macroEnabled.12",
        "image/gif",
        "application/octet-stream",
        "",
    ],
)
async def test_unsupported_mime(mime):
    with pytest.raises(UnsupportedFormat) as exc:
        await extract_document(b"data", mime=mime)
    assert exc.value.code == "unsupported_format"


async def test_filename_never_decides_format():
    with pytest.raises(UnsupportedFormat):
        await extract_document(fixture("invoice_text.pdf"), mime="application/octet-stream", filename="x.pdf")
    doc = await extract_document(fixture("invoice_text.pdf"), mime=PDF, filename="foto.png")
    assert doc.mime == PDF


async def test_mime_with_parameters_is_normalized():
    doc = await extract_document(b"hola", mime="text/plain; charset=utf-8")
    assert doc.mime == "text/plain"
