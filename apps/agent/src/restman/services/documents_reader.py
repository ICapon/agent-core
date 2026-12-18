"""Lectura de documentos de la App API para las tools del chat (KAN-324, F7).

- `DocumentsReader` (Protocol) + modelos Pydantic: es lo que usan `list_documents`, `get_document_summary` y
  `propose_finance_entry_from_document`; los tests usan `FakeDocumentsReader` (tests/documents_reader_fakes.py).
- `HttpDocumentsReader`: adaptador REAL sobre el cliente generado `agent_core_app_api` (operaciones `listInternalDocuments` /
  `getInternalDocument`), verificado contra la App API real en `test_contract_documents.py` (`-m contract`).

Aislamiento: el `tenant_id` siempre es explicito en la ruta y sale de la config del turno, nunca de argumentos del
modelo; la API responde 404 para documentos de otro tenant. Las tools filtran de nuevo (defensa en profundidad).
"""

import uuid
from datetime import date, datetime
from typing import Any, Protocol

import httpx2
from pydantic import BaseModel, Field

from agent_core.documents.types import SENSITIVE_CATEGORIES

# Estados cuyo documento puede mostrarse por el chat: `needs_review`, `pending` y `failed` no (enmienda 4: una
# clasificacion sin revisar humana no sale por el chat; una nomina mal clasificada no debe filtrarse).
CHAT_VISIBLE_STATUSES = frozenset({"classified", "confirmed"})
MAX_PAGE = 50


class DocumentsReaderError(Exception):
    """Fallo al leer documentos (red, 5xx, permisos, endpoint no disponible)."""


class DocumentRecord(BaseModel):
    """Espejo de la respuesta de `getInternalDocument` (un item de `listInternalDocuments`)."""

    media_asset_id: uuid.UUID
    tenant_id: uuid.UUID
    restaurant_id: uuid.UUID | None = None
    title: str | None = None
    category: str | None = None
    doc_type: str | None = None
    period_from: date | None = None
    period_to: date | None = None
    vendor: str | None = None
    amount: str | None = None  # decimal en string ('1884.00')
    currency: str | None = None
    classification_status: str = "pending"
    classification_confidence: float | None = None
    extracted_meta: dict[str, Any] = Field(default_factory=dict)
    created_by: uuid.UUID | None = None
    created_at: datetime | None = None


class DocumentPage(BaseModel):
    items: list[DocumentRecord] = Field(default_factory=list)
    total: int = 0


def chat_visible(record: DocumentRecord) -> bool:
    """Un documento solo sale por el chat si esta clasificado/confirmado, tiene categoria y no es sensible."""
    return (
        record.category is not None
        and record.category not in SENSITIVE_CATEGORIES
        and record.classification_status in CHAT_VISIBLE_STATUSES
    )


class DocumentsReader(Protocol):
    async def get_document(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> DocumentRecord | None:
        """None si no existe o es de otro tenant (404)."""
        ...

    async def list_documents(
        self,
        tenant_id: uuid.UUID,
        *,
        category: str | None = None,
        status: str | None = None,
        restaurant_id: uuid.UUID | None = None,
        period_from: date | None = None,
        period_to: date | None = None,
        limit: int = 20,
        offset: int = 0,
        exclude_sensitive: bool = True,
    ) -> DocumentPage: ...


# --- Adaptador REAL ----------------------------------------------------------------------------------------------------

_TRANSPORT_ERRORS: tuple[type[Exception], ...] = (httpx2.HTTPError, KeyError, ValueError, TypeError)


class HttpDocumentsReader:
    """Lectura con el cliente generado y el token de servicio del cliente interno (como `HttpFinanceSource`)."""

    def __init__(self, internal_client: Any) -> None:
        self._api = internal_client  # `InternalApiClient` de agent_core_internal_client

    @property
    def _client(self) -> Any:
        return self._api._client

    async def get_document(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> DocumentRecord | None:
        from agent_core_app_api.api.internal import get_internal_document as op

        try:
            r = await op.asyncio_detailed(tenant_id, document_id, client=self._client)
        except _TRANSPORT_ERRORS as exc:
            raise DocumentsReaderError(f"Fallo de red al leer documentos: {type(exc).__name__}") from exc
        if int(r.status_code) == 404:
            return None
        if int(r.status_code) != 200 or r.parsed is None:
            raise DocumentsReaderError(f"La App API respondio {int(r.status_code)} al leer el documento")
        return DocumentRecord.model_validate(r.parsed.to_dict())

    async def list_documents(
        self,
        tenant_id: uuid.UUID,
        *,
        category: str | None = None,
        status: str | None = None,
        restaurant_id: uuid.UUID | None = None,
        period_from: date | None = None,
        period_to: date | None = None,
        limit: int = 20,
        offset: int = 0,
        exclude_sensitive: bool = True,
    ) -> DocumentPage:
        from agent_core_app_api.api.internal import list_internal_documents as op
        from agent_core_app_api.models.list_internal_documents_category import ListInternalDocumentsCategory
        from agent_core_app_api.models.list_internal_documents_status import ListInternalDocumentsStatus
        from agent_core_app_api.types import UNSET

        try:
            r = await op.asyncio_detailed(
                tenant_id,
                client=self._client,
                category=ListInternalDocumentsCategory(category) if category else UNSET,
                status=ListInternalDocumentsStatus(status) if status else UNSET,
                restaurant_id=restaurant_id if restaurant_id is not None else UNSET,
                period_from=period_from.isoformat() if period_from else UNSET,
                period_to=period_to.isoformat() if period_to else UNSET,
                exclude_sensitive=exclude_sensitive,
                limit=float(max(1, min(limit, MAX_PAGE))),
                offset=float(max(0, offset)),
            )
        except _TRANSPORT_ERRORS as exc:
            raise DocumentsReaderError(f"Fallo de red al listar documentos: {type(exc).__name__}") from exc
        if int(r.status_code) == 404:
            return DocumentPage()  # tenant inexistente: sin documentos (no revela si existe)
        if int(r.status_code) != 200 or r.parsed is None:
            raise DocumentsReaderError(f"La App API respondio {int(r.status_code)} al listar documentos")
        body = r.parsed.to_dict()
        return DocumentPage(
            items=[DocumentRecord.model_validate(i) for i in body.get("items", [])], total=int(body.get("total", 0))
        )


def build_documents_reader(business_client: Any) -> DocumentsReader | None:
    """Siempre activo si hay cliente HTTP de negocio (con `AGENT_CORE_SERVICE_TOKEN`); si no, no hay lector."""
    if business_client is None or not hasattr(business_client, "_api"):
        return None
    return HttpDocumentsReader(business_client._api)
