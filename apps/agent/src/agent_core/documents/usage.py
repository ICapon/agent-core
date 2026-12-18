"""Cuotas diarias y consumo del pipeline de documentos (KAN-324, F7).

- `QuotaExceeded`: se lanza cuando un tenant agota su tope diario (documentos clasificados o paginas de vision).
- `QuotaVision`: envuelve el `VisionOcr` del job; consume una pagina de la cuota por cada transcripcion y corta la
  extraccion con `QuotaExceeded` al agotarse (el worker aplaza el job; nada se pierde).
- `capture_llm_usage`: suma tokens de entrada/salida de las llamadas LLM del bloque (clasificador y vision) leyendo
  `usage_metadata` de las respuestas (langchain_core). Con LLM fake no hay metadatos: 0 tokens.
- `estimate_cost_usd`: costo estimado a partir de los precios configurables (`AGENT_CORE_DOCUMENTS_COST_USD_PER_MTOK_*`).

Sin contenido de documentos: solo contadores y ids de tenant.
"""

import contextlib
import uuid
from collections.abc import Iterator
from dataclasses import dataclass

from langchain_core.callbacks import UsageMetadataCallbackHandler, get_usage_metadata_callback

from agent_core.core.config import Settings
from agent_core.documents.types import VisionOcr
from agent_core.repositories.document_usage import UsageStore

QuotaKind = str  # 'documents' | 'vision_pages'


class QuotaExceeded(Exception):
    """Tope diario agotado para `kind` ('documents' | 'vision_pages')."""

    def __init__(self, kind: QuotaKind) -> None:
        super().__init__(f"daily quota exceeded: {kind}")
        self.kind = kind


class QuotaVision:
    """`VisionOcr` con cuota por tenant/dia. `pages` cuenta las paginas consumidas por ESTE job."""

    def __init__(self, inner: VisionOcr, store: UsageStore, tenant_id: uuid.UUID, limit: int) -> None:
        self._inner = inner
        self._store = store
        self._tenant_id = tenant_id
        self._limit = limit
        self.pages = 0

    async def transcribe(self, image: bytes, mime: str, *, hint: str | None = None) -> str:
        if not await self._store.try_consume(self._tenant_id, "vision_pages", self._limit):
            raise QuotaExceeded("vision_pages")
        self.pages += 1
        return await self._inner.transcribe(image, mime, hint=hint)


@dataclass
class LlmUsage:
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, other: "LlmUsage") -> None:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens


@contextlib.contextmanager
def capture_llm_usage() -> Iterator[LlmUsage]:
    """Acumula tokens de las llamadas LLM hechas dentro del bloque (se rellena al salir)."""
    usage = LlmUsage()
    with get_usage_metadata_callback() as handler:
        try:
            yield usage
        finally:
            usage.add(_totals(handler))


def _totals(handler: UsageMetadataCallbackHandler) -> LlmUsage:
    total = LlmUsage()
    for meta in handler.usage_metadata.values():
        total.input_tokens += int(meta.get("input_tokens", 0) or 0)
        total.output_tokens += int(meta.get("output_tokens", 0) or 0)
    return total


def estimate_embedding_tokens(char_count: int) -> int:
    """Misma estimacion que el chunker: ceil(chars / 4)."""
    return -(-max(char_count, 0) // 4)


def estimate_cost_usd(
    settings: Settings, *, llm_input: int = 0, llm_output: int = 0, embedding: int = 0
) -> dict[str, float]:
    """Costo estimado por componente (USD). Solo para metricas/alertas: no es facturacion."""
    return {
        "llm_input": llm_input * settings.documents_cost_usd_per_mtok_input / 1_000_000,
        "llm_output": llm_output * settings.documents_cost_usd_per_mtok_output / 1_000_000,
        "embedding": embedding * settings.documents_cost_usd_per_mtok_embedding / 1_000_000,
    }
