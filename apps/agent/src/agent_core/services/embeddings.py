"""Proveedor de embeddings de la memoria larga (plan Confluence 2228237 D11, decision A1). Dueno: KAN-105.

- `OpenAIEmbeddingProvider`: OpenAI `text-embedding-3-small`, 1536 dim (via `langchain-openai`, ya en el stack).
- `FakeEmbeddingProvider`: determinista y sin red (tests/e2e/CI, como `llm_provider=fake`). Bolsa de palabras con
  hashing: textos que comparten palabras tienen similitud coseno alta, asi la recuperacion es comprobable.

`AGENT_CORE_EMBEDDING_PROVIDER=auto` (defecto) usa `fake` si `AGENT_CORE_LLM_PROVIDER=fake` y OpenAI en otro caso.
Cada fila de `agent.memories` guarda `provider.model` y `provider.dim`: solo se comparan vectores del mismo modelo.

La llamada al proveedor es lenta (red, reintentos; hasta ~45 s con OpenAI): se hace SIEMPRE fuera de la transaccion
que guarda la memoria (`embed_document` -> `DocumentEmbedding`, KAN-112), para no retener conexion ni locks.
"""

import hashlib
import math
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol, runtime_checkable

from agent_core.core.config import Settings, get_settings
from agent_core.db.models_memory import EMBEDDING_DIM
from agent_core.services.errors import BadGatewayError, ServiceUnavailableError


class EmbeddingError(BadGatewayError):
    """El proveedor de embeddings fallo (red, cuota, respuesta invalida)."""

    detail = "No se pudo calcular el embedding; intenta de nuevo mas tarde"


class EmbeddingUnavailableError(ServiceUnavailableError):
    """No hay proveedor de embeddings configurado (p. ej. falta AGENT_CORE_OPENAI_API_KEY)."""

    detail = "Memoria no disponible: proveedor de embeddings no configurado"


@runtime_checkable
class EmbeddingProvider(Protocol):
    """Calcula embeddings normalizados de dimension `dim`. `model` identifica el espacio vectorial."""

    model: str
    dim: int

    async def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    async def embed_query(self, text: str) -> list[float]: ...


@dataclass(frozen=True)
class DocumentEmbedding:
    """Embedding ya calculado de `text` con el modelo `model` (dimension `dim`). Se calcula ANTES de abrir la
    transaccion que lo guarda: el repositorio nunca llama al proveedor (KAN-112)."""

    text: str
    vector: list[float]
    model: str
    dim: int


async def embed_document(provider: EmbeddingProvider, text: str) -> DocumentEmbedding:
    """Embedding de un documento (memoria) listo para guardar. Propaga `EmbeddingError` del proveedor."""
    vector = (await provider.embed_documents([text]))[0]
    return DocumentEmbedding(text=text, vector=vector, model=provider.model, dim=provider.dim)


_WORD = re.compile(r"[a-z0-9]+")


def _fold(text: str) -> str:
    """Minusculas sin acentos (\"Bebidas\" == \"bebidas\", \"café\" == \"cafe\")."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _stem(word: str) -> str:
    """Plural simple del espanol: \"bebidas\" -> \"bebida\", \"precios\" -> \"precio\"."""
    if len(word) > 4 and word.endswith("es") and word[-3] not in "aeiou":
        return word[:-2]
    if len(word) > 3 and word.endswith("s"):
        return word[:-1]
    return word


class FakeEmbeddingProvider:
    """Determinista, sin red: cada palabra (normalizada) suma en una posicion fija del vector (blake2b)."""

    model = "fake-bow-v1"

    def __init__(self, dim: int = EMBEDDING_DIM) -> None:
        self.dim = dim

    def _vector(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        for word in _WORD.findall(_fold(text)):
            digest = hashlib.blake2b(_stem(word).encode(), digest_size=8).digest()
            vec[int.from_bytes(digest, "big") % self.dim] += 1.0
        norm = math.sqrt(sum(x * x for x in vec))
        if norm == 0:  # texto sin palabras: vector unitario fijo (pgvector no admite el vector cero con coseno)
            vec[0] = 1.0
            return vec
        return [x / norm for x in vec]

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(t) for t in texts]

    async def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


class OpenAIEmbeddingProvider:
    """OpenAI `text-embedding-3-small` (1536 dim) via `langchain_openai.OpenAIEmbeddings`."""

    def __init__(self, api_key: str, model: str = "text-embedding-3-small", dim: int = EMBEDDING_DIM) -> None:
        from langchain_openai import OpenAIEmbeddings
        from pydantic import SecretStr

        self.model = model
        self.dim = dim
        # check_embedding_ctx_length=False: las memorias son cortas (limite de caracteres) y asi no se descarga
        # el tokenizador de tiktoken en runtime.
        self._client = OpenAIEmbeddings(
            model=model,
            dimensions=dim,
            api_key=SecretStr(api_key),
            check_embedding_ctx_length=False,
            max_retries=2,
            timeout=15,
        )

    def _check(self, vectors: list[list[float]]) -> list[list[float]]:
        if any(len(v) != self.dim for v in vectors):
            raise EmbeddingError("El proveedor de embeddings devolvio una dimension inesperada")
        return vectors

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        try:
            vectors = await self._client.aembed_documents(texts)
        except Exception as exc:
            raise EmbeddingError() from exc
        return self._check(vectors)

    async def embed_query(self, text: str) -> list[float]:
        try:
            vector = await self._client.aembed_query(text)
        except Exception as exc:
            raise EmbeddingError() from exc
        return self._check([vector])[0]


def resolve_provider_name(settings: Settings) -> str:
    name = settings.embedding_provider.strip().lower()
    if name in ("", "auto"):
        return "fake" if settings.llm_provider == "fake" else "openai"
    return name


def build_embedding_provider(settings: Settings) -> EmbeddingProvider:
    """Proveedor configurado. Lanza `EmbeddingUnavailableError` si falta configuracion (falla cerrado)."""
    name = resolve_provider_name(settings)
    if name == "fake":
        return FakeEmbeddingProvider()
    if name == "openai":
        if not settings.openai_api_key:
            raise EmbeddingUnavailableError()
        return OpenAIEmbeddingProvider(settings.openai_api_key, settings.embedding_model)
    raise EmbeddingUnavailableError(f"Proveedor de embeddings desconocido: {name}")


@lru_cache
def _cached_provider() -> EmbeddingProvider:
    return build_embedding_provider(get_settings())


def get_embedding_provider() -> EmbeddingProvider:
    """Proveedor del proceso (cacheado). Las rutas lo reciben por dependencia y los tests lo sustituyen."""
    return _cached_provider()
