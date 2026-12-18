"""KAN-105: EmbeddingProvider (fake determinista y OpenAI) y seleccion por configuracion. Sin red."""

import math

import pytest

from agent_core.core.config import Settings
from agent_core.db.models_memory import EMBEDDING_DIM
from agent_core.services.embeddings import (
    EmbeddingError,
    EmbeddingProvider,
    EmbeddingUnavailableError,
    FakeEmbeddingProvider,
    OpenAIEmbeddingProvider,
    build_embedding_provider,
    resolve_provider_name,
)


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


async def test_fake_is_deterministic_normalized_and_semantic_enough():
    emb = FakeEmbeddingProvider()
    assert isinstance(emb, EmbeddingProvider)
    a = await emb.embed_query("Nunca subas el precio de las bebidas")
    again = (await FakeEmbeddingProvider().embed_documents(["Nunca subas el precio de las bebidas"]))[0]
    assert a == again  # determinista entre instancias/procesos (blake2b, no hash() con sal)
    assert len(a) == EMBEDDING_DIM == emb.dim
    assert math.isclose(math.sqrt(sum(x * x for x in a)), 1.0)
    # Comparte palabras (con acentos/plurales normalizados) => mas parecido que un texto sin relacion.
    related = await emb.embed_query("¿Subo el PRECIO de la bebida?")
    unrelated = await emb.embed_query("calendario de vacaciones de la oficina centro")
    assert cosine(a, related) > cosine(a, unrelated)
    # Texto sin palabras: vector unitario valido (pgvector no admite el vector cero con coseno).
    empty = await emb.embed_query("¿?")
    assert math.isclose(sum(x * x for x in empty), 1.0)


@pytest.mark.parametrize(
    ("provider", "llm", "expected"),
    [("auto", "fake", "fake"), ("auto", "anthropic", "openai"), ("", "openai", "openai"), ("fake", "anthropic", "fake")],
)
def test_provider_selection(provider, llm, expected):
    assert resolve_provider_name(Settings(embedding_provider=provider, llm_provider=llm)) == expected


def test_build_provider_fails_closed_without_key():
    with pytest.raises(EmbeddingUnavailableError):
        build_embedding_provider(Settings(embedding_provider="openai", openai_api_key=""))
    with pytest.raises(EmbeddingUnavailableError):
        build_embedding_provider(Settings(embedding_provider="otro"))
    assert isinstance(build_embedding_provider(Settings(embedding_provider="fake")), FakeEmbeddingProvider)


def test_openai_provider_uses_text_embedding_3_small_1536():
    p = build_embedding_provider(Settings(embedding_provider="openai", openai_api_key="sk-test"))
    assert isinstance(p, OpenAIEmbeddingProvider)
    assert (p.model, p.dim) == ("text-embedding-3-small", 1536)
    assert (p._client.model, p._client.dimensions) == ("text-embedding-3-small", 1536)
    assert p._client.check_embedding_ctx_length is False  # sin descarga de tiktoken en runtime


class _StubClient:
    def __init__(self, dim: int = EMBEDDING_DIM, fail: bool = False) -> None:
        self.dim, self.fail = dim, fail

    async def aembed_query(self, text: str) -> list[float]:
        if self.fail:
            raise RuntimeError("openai caido")
        return [0.0] * self.dim

    async def aembed_documents(self, texts: list[str]) -> list[list[float]]:
        return [await self.aembed_query(t) for t in texts]


async def test_openai_provider_wraps_errors_and_checks_dimension():
    p = OpenAIEmbeddingProvider("sk-test")
    p._client = _StubClient()
    assert len(await p.embed_query("hola")) == EMBEDDING_DIM
    p._client = _StubClient(fail=True)
    with pytest.raises(EmbeddingError):
        await p.embed_documents(["hola"])
    p._client = _StubClient(dim=3)
    with pytest.raises(EmbeddingError):
        await p.embed_query("hola")
