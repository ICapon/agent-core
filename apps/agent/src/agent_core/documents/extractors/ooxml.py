"""Validación previa de contenedores OOXML (docx/xlsx): zip bombs, macros y estructura. No descomprime nada."""
from __future__ import annotations

import io
import zipfile

from agent_core.documents.extractors._common import ExtractionLimits
from agent_core.documents.types import CorruptFile, TooLarge, UnsupportedFormat

MAX_ZIP_ENTRIES = 10_000  # igual que DOCUMENTS_MAX_ZIP_ENTRIES de la API
MAX_RATIO = 200  # uncompressed / compressed por entrada (se ignoran entradas < 1 KiB)


def check_ooxml(data: bytes, limits: ExtractionLimits, required_entry: str) -> None:
    """Lee solo el directorio central. Lanza `CorruptFile`, `TooLarge` o `UnsupportedFormat` (macros)."""
    if not data.startswith(b"PK\x03\x04"):
        raise CorruptFile("El archivo no es un contenedor OOXML válido")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise CorruptFile("El archivo zip está dañado") from exc
    with zf:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise TooLarge("El archivo contiene demasiadas entradas")
        total = 0
        names: set[str] = set()
        for info in infos:
            names.add(info.filename)
            total += info.file_size
            if info.file_size >= 1024 and info.file_size / max(info.compress_size, 1) > MAX_RATIO:
                raise TooLarge("Relación de compresión sospechosa")
            if info.file_size > limits.max_uncompressed_bytes or total > limits.max_uncompressed_bytes:
                raise TooLarge("El contenido descomprimido excede el límite")
            if info.filename.lower().endswith("vbaproject.bin"):
                raise UnsupportedFormat("Los archivos con macros no están soportados")
        if "[Content_Types].xml" not in names or required_entry not in names:
            raise CorruptFile("Estructura OOXML incompleta")
