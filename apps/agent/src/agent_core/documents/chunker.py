"""Chunker puro de documentos extraidos (KAN-321, contrato docs/documents-contract.md seccion 6.3).

Funcion pura y determinista: mismo `ExtractedDocument` => mismos chunks. Reglas:
- Tokens estimados como `ceil(len(texto) / 4)` (sin tokenizador: `services/embeddings.py` evita descargarlo).
- Un chunk nunca cruza secciones: conserva `section_index`, `page` y `sheet` de su seccion.
- Texto: se corta en limites de parrafo/linea (y, solo si una unidad no cabe, en espacios o caracteres); entre chunks
  consecutivos de la misma seccion hay un solape de `overlap_tokens`.
- Tablas markdown (hojas): se trocea por filas y cada chunk repite la cabecera; una fila no se parte salvo que supere
  el tope (entonces se corta por celda). Las filas son autocontenidas, por eso no llevan solape.
- Una seccion menor a `min_tokens` produce un solo chunk; el texto vacio se omite.
"""

import math
import re
from itertools import pairwise

from agent_core.documents.types import Chunk, ExtractedDocument, ExtractedSection

_CHARS_PER_TOKEN = 4
_SEPARATOR_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def estimate_tokens(text: str) -> int:
    return math.ceil(len(text) / _CHARS_PER_TOKEN) if text else 0


def chunk_document(
    doc: ExtractedDocument,
    *,
    target_tokens: int = 650,
    max_tokens: int = 800,
    overlap_tokens: int = 80,
    min_tokens: int = 20,
) -> list[Chunk]:
    """Trocea el documento en chunks de ~`target_tokens` (nunca mas de `max_tokens`), con `chunk_index` 0..n-1."""
    if target_tokens < 1 or max_tokens < target_tokens or overlap_tokens < 0 or overlap_tokens >= max_tokens:
        raise ValueError("Parametros de chunking invalidos")
    # El cuerpo de un chunk de texto deja sitio al solape para no superar `max_tokens`.
    body_chars = max(1, min(target_tokens, max_tokens - overlap_tokens)) * _CHARS_PER_TOKEN
    table_chars = target_tokens * _CHARS_PER_TOKEN
    max_chars = max_tokens * _CHARS_PER_TOKEN
    overlap_chars = overlap_tokens * _CHARS_PER_TOKEN
    min_chars = min_tokens * _CHARS_PER_TOKEN

    chunks: list[Chunk] = []
    for section in doc.sections:
        content = (section.markdown if section.markdown and section.markdown.strip() else section.text) or ""
        content = content.strip()
        if not content:
            continue
        lines = content.splitlines()
        if len(lines) >= 2 and lines[0].lstrip().startswith("|") and _SEPARATOR_RE.match(lines[1]):
            pieces = _table_pieces(lines, table_chars, max_chars)
        elif section.kind == "sheet" and not content.lstrip().startswith("|"):
            pieces = _rows_pieces(section, lines, table_chars, max_chars)
        else:
            pieces = _text_pieces(content, body_chars, overlap_chars, min_chars)
        for piece in pieces:
            chunks.append(_make(section, len(chunks), piece))
    return chunks


def _make(section: ExtractedSection, index: int, text: str) -> Chunk:
    return Chunk(
        chunk_index=index,
        section_index=section.index,
        page=section.page,
        sheet=section.sheet,
        text=text,
        token_count=estimate_tokens(text),
    )


# ---------- texto libre ----------


def _hard_split(text: str, limit: int) -> list[str]:
    """Corta `text` en trozos de a lo sumo `limit` caracteres, preferentemente en un espacio."""
    out: list[str] = []
    rest = text.strip()
    while len(rest) > limit:
        cut = rest.rfind(" ", 0, limit + 1)
        if cut < limit // 2:  # sin espacio razonable: corte duro
            cut = limit
        out.append(rest[:cut].strip())
        rest = rest[cut:].strip()
    if rest:
        out.append(rest)
    return out


def _units(text: str, limit: int) -> list[tuple[str, str]]:
    """(texto, separador previo): parrafos; los que no caben se bajan a lineas y luego a trozos."""
    units: list[tuple[str, str]] = []
    for pi, para in enumerate(re.split(r"\n\s*\n", text)):
        para = para.strip()
        if not para:
            continue
        sep = "\n\n" if pi else ""
        if len(para) <= limit:
            units.append((para, sep))
            continue
        first = True
        for line in para.splitlines():
            line = line.strip()
            if not line:
                continue
            for part in _hard_split(line, limit) if len(line) > limit else [line]:
                units.append((part, sep if first else "\n"))
                first = False
    return units


def _text_pieces(text: str, limit: int, overlap_chars: int, min_chars: int) -> list[str]:
    bodies: list[str] = []
    current = ""
    for unit, sep in _units(text, limit):
        if not current:
            current = unit
        elif len(current) + len(sep) + len(unit) <= limit:
            current += sep + unit
        else:
            bodies.append(current)
            current = unit
    if current:
        bodies.append(current)
    # Una cola diminuta se fusiona con el chunk anterior si cabe (evita fragmentos casi vacios).
    if len(bodies) > 1 and len(bodies[-1]) < min_chars and len(bodies[-2]) + 2 + len(bodies[-1]) <= limit:
        bodies[-2] = bodies[-2] + "\n\n" + bodies.pop()
    pieces = [bodies[0]] if bodies else []
    for prev, body in pairwise(bodies):
        tail = _overlap_tail(prev, overlap_chars)
        pieces.append(f"{tail}\n\n{body}" if tail else body)
    return pieces


def _overlap_tail(text: str, overlap_chars: int) -> str:
    """Los ultimos ~`overlap_chars` caracteres de `text`, empezando en un limite de palabra."""
    if overlap_chars <= 0 or not text:
        return ""
    if len(text) <= overlap_chars:
        return text
    tail = text[-overlap_chars:]
    if not text[-overlap_chars - 1].isspace():  # cortamos a media palabra: avanza al siguiente espacio
        cut = tail.find(" ")
        tail = tail[cut + 1 :] if cut != -1 else ""
    return tail.strip()


# ---------- tablas / hojas ----------


def _pack_rows(header: list[str], rows: list[str], limit: int, max_chars: int) -> list[str]:
    head = "\n".join(header)
    head_len = len(head) + 1 if head else 0
    pieces: list[str] = []
    current: list[str] = []
    size = head_len
    for row in rows:
        for part in _split_row(row, max(1, max_chars - head_len)):
            if current and size + len(part) + 1 > limit:
                pieces.append("\n".join([*header, *current]))
                current, size = [], head_len
            current.append(part)
            size += len(part) + 1
    if current:
        pieces.append("\n".join([*header, *current]))
    return pieces


def _split_row(row: str, limit: int) -> list[str]:
    """Una fila se conserva entera; si supera `limit`, se corta por celda (y por caracteres si una celda no cabe)."""
    if len(row) <= limit:
        return [row]
    if row.lstrip().startswith("|"):
        cells = [c.strip() for c in row.strip().strip("|").split("|")]
        parts: list[str] = []
        group: list[str] = []
        for cell in cells:
            for piece in _hard_split(cell, max(1, limit - 4)) if len(cell) > limit - 4 else [cell]:
                candidate = "| " + " | ".join([*group, piece]) + " |"
                if group and len(candidate) > limit:
                    parts.append("| " + " | ".join(group) + " |")
                    group = []
                group.append(piece)
        if group:
            parts.append("| " + " | ".join(group) + " |")
        return parts
    return _hard_split(row, limit)


def _table_pieces(lines: list[str], limit: int, max_chars: int) -> list[str]:
    header = lines[:2]
    rows = [ln for ln in lines[2:] if ln.strip()]
    if not rows:
        return ["\n".join(header)]
    return _pack_rows(header, rows, limit, max_chars)


def _rows_pieces(section: ExtractedSection, lines: list[str], limit: int, max_chars: int) -> list[str]:
    """Hoja sin markdown: filas en texto plano; la cabecera (si se conoce) se repite en cada chunk."""
    header = [" | ".join(section.headers)] if section.headers else []
    rows = [ln.strip() for ln in lines if ln.strip()]
    if header and rows and rows[0] == header[0]:
        rows = rows[1:]
    if not rows:
        return header
    return _pack_rows(header, rows, limit, max_chars)
