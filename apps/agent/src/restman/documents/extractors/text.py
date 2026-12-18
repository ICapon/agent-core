"""Extractor de texto plano (txt) y decodificación segura compartida con csv."""
from __future__ import annotations

from agent_core.documents.extractors._common import ExtractionLimits, finalize, split_text
from agent_core.documents.types import CorruptFile, ExtractedDocument, ExtractedSection


def decode_text(data: bytes) -> str:
    """UTF-8 (con o sin BOM) estricto; UTF-16 por BOM; si no, cp1252 (superconjunto práctico de latin-1).

    Bytes NUL sin BOM UTF-16 indican un binario: `CorruptFile`. Nunca lanza por UTF-8 inválido:
    cae a cp1252 con `errors='replace'` (5 bytes sin mapeo).
    """
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise CorruptFile("Texto UTF-16 inválido") from exc
    if b"\x00" in data[:8192]:
        raise CorruptFile("El archivo parece binario (contiene bytes NUL)")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def extract_txt(data: bytes, mime: str, limits: ExtractionLimits) -> ExtractedDocument:
    text = decode_text(data)
    blocks = split_text(text)
    sections = [
        ExtractedSection(index=i, kind="section", label=f"Sección {i + 1}", text=block)
        for i, block in enumerate(blocks)
    ]
    return finalize(
        mime, sections, metadata={"section_count": len(sections)}, warnings=[], max_chars_total=limits.max_chars_total
    )
