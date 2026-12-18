"""KAN-321: chunker puro de documentos (sin BD)."""

from itertools import pairwise

import pytest

from agent_core.documents.chunker import chunk_document, estimate_tokens
from agent_core.documents.types import ExtractedDocument, ExtractedSection


def doc(*sections: ExtractedSection) -> ExtractedDocument:
    return ExtractedDocument(mime="text/plain", sections=list(sections))


def section(index=0, text="", **kw) -> ExtractedSection:
    kw.setdefault("kind", "section")
    kw.setdefault("label", f"Seccion {index}")
    return ExtractedSection(index=index, text=text, **kw)


def paragraphs(n: int, words: int = 60, prefix="alfa") -> str:
    return "\n\n".join(f"{prefix}{i} " + " ".join(f"palabra{i}x{j}" for j in range(words)) for i in range(n))


def test_estimate_tokens():
    assert estimate_tokens("") == 0
    assert estimate_tokens("abcd") == 1
    assert estimate_tokens("abcde") == 2


def test_short_section_is_a_single_chunk_and_empty_is_skipped():
    chunks = chunk_document(doc(section(0, "Hola"), section(1, "   \n "), section(2, "Adios")))
    assert [c.text for c in chunks] == ["Hola", "Adios"]
    assert [c.chunk_index for c in chunks] == [0, 1]
    assert [c.section_index for c in chunks] == [0, 2]  # el indice de seccion se conserva


def test_page_and_sheet_are_kept_and_chunks_never_cross_sections():
    pages = [section(i, paragraphs(12, prefix=f"pag{i}"), kind="page", page=i + 1, label=f"Pagina {i + 1}") for i in range(3)]
    chunks = chunk_document(doc(*pages))
    assert {c.page for c in chunks} == {1, 2, 3}
    for c in chunks:
        assert c.page == c.section_index + 1
        # ningun chunk mezcla texto de otra pagina
        others = {f"pag{i}" for i in range(3)} - {f"pag{c.section_index}"}
        assert not any(o in c.text for o in others)


def test_respects_max_tokens_and_covers_all_text_with_overlap():
    text = paragraphs(40)
    chunks = chunk_document(doc(section(0, text)))
    assert len(chunks) > 3
    assert all(c.token_count <= 800 for c in chunks)
    assert all(c.token_count == estimate_tokens(c.text) for c in chunks)
    joined = "\n".join(c.text for c in chunks)
    for i in range(40):  # nada se pierde
        assert f"alfa{i} " in joined
    # solape: el inicio de cada chunk repite el final del anterior
    for prev, nxt in pairwise(chunks):
        last_words = prev.text.split()[-5:]
        assert " ".join(last_words) in nxt.text


def test_deterministic():
    d = doc(section(0, paragraphs(30)), section(1, paragraphs(5, prefix="beta")))
    assert chunk_document(d) == chunk_document(d)


def test_huge_single_paragraph_is_split_under_max():
    text = " ".join(f"w{i}" for i in range(6000))  # un solo parrafo sin saltos
    chunks = chunk_document(doc(section(0, text)))
    assert len(chunks) > 1 and all(c.token_count <= 800 for c in chunks)
    # texto sin espacios: corte duro
    chunks = chunk_document(doc(section(0, "x" * 10000)))
    assert len(chunks) > 1 and all(c.token_count <= 800 for c in chunks)


def test_tiny_tail_is_merged():
    # parrafos de ~2000 chars: 650 tokens = 2600 chars de objetivo; el cuerpo es min(650, 720)*4
    big = "a" * 2500
    chunks = chunk_document(doc(section(0, f"{big}\n\nfin")), )
    assert len(chunks) == 1 or all(c.token_count >= 2 for c in chunks)
    assert "fin" in chunks[-1].text


def table(rows: int) -> str:
    lines = ["| Producto | Ventas |", "| --- | --- |"]
    lines += [f"| Producto {i} con descripcion larga para ocupar espacio | {i * 10} |" for i in range(rows)]
    return "\n".join(lines)


def test_sheet_chunks_repeat_header_and_keep_rows_whole():
    md = table(300)
    sheet = section(0, "texto plano", kind="sheet", label="Ventas", sheet="Ventas", markdown=md, headers=["Producto", "Ventas"])
    chunks = chunk_document(doc(sheet))
    assert len(chunks) > 1
    seen = []
    for c in chunks:
        lines = c.text.splitlines()
        assert lines[0] == "| Producto | Ventas |" and lines[1] == "| --- | --- |"
        assert c.sheet == "Ventas" and c.token_count <= 800
        seen += lines[2:]
    assert seen == md.splitlines()[2:]  # cada fila exactamente una vez, sin partir


def test_sheet_oversized_row_is_split_by_cell():
    cells = [f"celda{i} " + "z" * 500 for i in range(12)]
    md = "| " + " | ".join(f"c{i}" for i in range(12)) + " |\n| " + " | ".join("---" for _ in range(12)) + " |\n| " + " | ".join(cells) + " |"
    chunks = chunk_document(doc(section(0, "x", kind="sheet", label="H", sheet="H", markdown=md)))
    assert len(chunks) > 1 and all(c.token_count <= 800 for c in chunks)
    joined = "\n".join(c.text for c in chunks)
    assert all(f"celda{i}" in joined for i in range(12))


def test_plain_sheet_without_markdown_uses_headers():
    rows = "\n".join(f"fila{i} {i}" for i in range(400))
    chunks = chunk_document(doc(section(0, rows, kind="sheet", label="H", sheet="H", headers=["nombre", "valor"])))
    assert len(chunks) > 1
    assert all(c.text.startswith("nombre | valor\n") for c in chunks)


def test_prefers_markdown_over_text():
    chunks = chunk_document(doc(section(0, "plano", markdown="# Titulo\n\ncontenido markdown")))
    assert "markdown" in chunks[0].text and "plano" not in chunks[0].text


@pytest.mark.parametrize("kw", [{"target_tokens": 0}, {"max_tokens": 10, "target_tokens": 20}, {"overlap_tokens": 800}])
def test_invalid_params(kw):
    with pytest.raises(ValueError):
        chunk_document(doc(section(0, "x")), **kw)
