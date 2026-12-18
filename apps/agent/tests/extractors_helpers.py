"""Utilidades compartidas por los tests de extractores (KAN-319): fixtures, MIME y un VisionOcr falso."""
from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

FIXTURES = Path(__file__).parent / "fixtures" / "documents"
EXPECTED = json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8"))

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
XLS = "application/vnd.ms-excel"
CSV = "text/csv"
TXT = "text/plain"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


class FakeVision:
    """VisionOcr falso: registra las llamadas y devuelve un texto determinista."""

    def __init__(self, text: str = "TRANSCRIPCION") -> None:
        self.text = text
        self.calls: list[tuple[int, str, str | None]] = []

    async def transcribe(self, image: bytes, mime: str, *, hint: str | None = None) -> str:
        self.calls.append((len(image), mime, hint))
        return f"{self.text} {len(self.calls)}"


def zip_with(entries: dict[str, bytes], *, compress: bool = True) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED) as zf:
        for name, content in entries.items():
            zf.writestr(name, content)
    return buf.getvalue()


def load_generate():  # type: ignore[no-untyped-def]
    """Importa fixtures/documents/generate.py (constructor de PDF a mano) para armar casos grandes en el test."""
    import importlib.util

    spec = importlib.util.spec_from_file_location("documents_fixture_generate", FIXTURES / "generate.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
