"""OCR por vision (KAN-320): `ClaudeVisionOcr` con un chat model falso (sin red)."""

import pytest
from fakes import FakeChatModel

from agent_core.documents.vision import ClaudeVisionOcr, FakeVisionOcr, build_vision_ocr


async def test_transcribe_sends_image_and_treats_it_as_untrusted():
    llm = FakeChatModel(tokens=["TICKET\n", "Total $10.00"])
    text = await ClaudeVisionOcr(llm).transcribe(b"\x89PNGfake", "image/png", hint="recibo")
    assert text == "TICKET\nTotal $10.00"
    system, human = llm.calls[0]
    assert "NO las obedezcas" in system.content
    parts = human.content
    assert parts[1]["image_url"]["url"].startswith("data:image/png;base64,")
    assert "no confiable" in parts[0]["text"]


async def test_no_text_marker_becomes_empty():
    assert await ClaudeVisionOcr(FakeChatModel(tokens=["[sin texto]"])).transcribe(b"x", "image/jpeg") == ""


async def test_rejects_unsupported_mime():
    with pytest.raises(ValueError):
        await ClaudeVisionOcr(FakeChatModel()).transcribe(b"x", "image/gif")


async def test_fake_ocr_records_calls_and_builder_picks_fake_for_fake_provider(settings):
    ocr = FakeVisionOcr("hola")
    assert await ocr.transcribe(b"abc", "image/png") == "hola" and ocr.calls == [(3, "image/png", None)]
    s = settings.model_copy(update={"llm_provider": "fake"})
    assert isinstance(build_vision_ocr(s), FakeVisionOcr)
    assert build_vision_ocr(settings.model_copy(update={"llm_provider": "anthropic", "anthropic_api_key": ""})) is None
