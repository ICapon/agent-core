"""Acceso del agente a la API interna de documentos de la App API (`/internal/documents/*`, contrato seccion 3).

- `DocumentsClient` (Protocol) + modelos Pydantic (espejo del contrato) + excepciones: es lo que usa el worker; los
  tests usan `FakeDocumentsClient` (tests/documents_fakes.py).
- `HttpDocumentsClient`: adaptador REAL sobre el cliente generado `agent_core_app_api` (KAN-318), verificado contra la App
  API real con `pnpm nx run agent:contract` (test_contract_documents.py). Los imports del cliente generado son
  perezosos para que los tests unitarios no dependan de el.
"""

import json
import uuid
from datetime import date, datetime
from typing import Any, Literal, Protocol

import httpx2
from pydantic import BaseModel, Field

JobType = Literal["classify", "sync_metadata", "delete_index"]
_SUCCESS = (200, 201, 204)
# Errores de transporte (httpx2) o de parseo del cuerpo en el cliente generado: se traducen a DocumentsClientError.
_TRANSPORT_ERRORS: tuple[type[Exception], ...] = (httpx2.HTTPError, KeyError, ValueError, TypeError)


class DocumentsClientError(Exception):
    """Fallo de la API interna de documentos (red, 5xx, 401/403, 422)."""


class DocumentNotFound(DocumentsClientError):
    """404: documento inexistente o de otro tenant."""


class DocumentConflict(DocumentsClientError):
    """409 con codigo: claim_mismatch | document_edited | document_deleted | not_ready | otro."""

    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(f"{code}: {message}" if message else code)
        self.code = code


class DocumentJob(BaseModel):
    """`DocumentJobDto`."""

    job_type: JobType
    claim_id: uuid.UUID
    lease_expires_at: datetime
    attempt: int
    tenant_id: uuid.UUID
    document_id: uuid.UUID
    restaurant_id: uuid.UUID | None = None
    kind: str
    content_type: str
    size_bytes: int
    original_filename: str | None = None
    checksum_sha256: str | None = None
    title: str | None = None
    category: str | None = None
    period_from: date | None = None
    period_to: date | None = None
    classification_status: str


class DocumentDownload(BaseModel):
    """`InternalDocumentDownloadDto`."""

    url: str
    expires_in: int
    content_type: str
    size_bytes: int
    checksum_sha256: str | None = None
    original_filename: str | None = None


class ClassificationUpdate(BaseModel):
    """`UpdateInternalDocumentClassificationDto` (el amount viaja como string)."""

    claim_id: uuid.UUID
    classification_status: Literal["classified", "needs_review", "failed"]
    category: str | None = None
    doc_type: str | None = None
    title: str | None = None
    period_from: date | None = None
    period_to: date | None = None
    vendor: str | None = None
    amount: str | None = None
    currency: str | None = None
    classification_confidence: float | None = None
    extracted_meta: dict[str, Any] = Field(default_factory=dict)
    error_code: str | None = None
    error_detail: str | None = Field(default=None, max_length=300)
    retryable: bool = False
    # Aplazamiento (p. ej. tope diario, `error_code=quota_exceeded`): la API reprograma a esa fecha sin consumir intento.
    retry_after_seconds: int | None = Field(default=None, ge=1, le=86400)

    def to_payload(self) -> dict[str, Any]:
        """JSON del contrato: sin claves vacias y con ids/fechas como string."""
        data = self.model_dump(mode="json", exclude_none=True)
        data.setdefault("extracted_meta", {})
        return data


class IndexUpdate(BaseModel):
    """`UpdateInternalDocumentIndexDto`."""

    claim_id: uuid.UUID
    index_status: Literal["indexed", "purged", "failed"]
    chunk_count: int | None = Field(default=None, ge=0)
    # Solo con `failed` (enmienda 2 del contrato): no toca la clasificacion ya guardada.
    error_code: str | None = None
    error_detail: str | None = Field(default=None, max_length=300)
    retryable: bool | None = None
    retry_after_seconds: int | None = Field(default=None, ge=1, le=86400)

    def to_payload(self) -> dict[str, Any]:
        return self.model_dump(mode="json", exclude_none=True)


class DocumentsClient(Protocol):
    async def claim_jobs(
        self, *, limit: int = 3, job_types: list[JobType] | None = None, worker_id: str | None = None
    ) -> list[DocumentJob]: ...

    async def get_download(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> DocumentDownload: ...

    async def update_classification(
        self, tenant_id: uuid.UUID, document_id: uuid.UUID, update: ClassificationUpdate
    ) -> None: ...

    async def update_index(self, tenant_id: uuid.UUID, document_id: uuid.UUID, update: IndexUpdate) -> None: ...


# --- Traduccion de errores HTTP (pura y testeable sin cliente generado) ---------------------------------------------


def _server_message(content: bytes | None) -> tuple[str, str]:
    """(codigo, mensaje) del cuerpo de error. El codigo (`claim_mismatch`...) puede venir en `error`/`code`/`message`."""
    try:
        data = json.loads(content or b"{}")
    except ValueError:
        return "", (content or b"").decode(errors="replace")[:300]
    if not isinstance(data, dict):
        return "", ""
    msg = data.get("message") or data.get("detail") or ""
    if isinstance(msg, list):
        msg = "; ".join(str(m) for m in msg)
    code = str(data.get("code") or data.get("error_code") or "")
    if not code:
        for known in ("claim_mismatch", "document_edited", "document_deleted"):
            if known in str(msg) or known in str(data.get("error", "")):
                code = known
                break
    return code, str(msg)[:300]


def raise_for_documents(response: Any, what: str) -> None:
    """404 -> DocumentNotFound; 409 -> DocumentConflict(code); otros no exitosos -> DocumentsClientError."""
    status = int(response.status_code)
    if status in _SUCCESS:
        return
    code, msg = _server_message(getattr(response, "content", b""))
    if status == 404:
        raise DocumentNotFound(f"No se encontro el documento al {what}")
    if status == 409:
        raise DocumentConflict(code or "conflict", msg)
    if status in (401, 403):
        raise DocumentsClientError(f"Sin permiso al {what} ({status}); revisa AGENT_CORE_SERVICE_TOKEN")
    raise DocumentsClientError(f"Error {status} al {what}: {msg}")


# --- Adaptador REAL (aislado; depende del cliente generado por A) ---------------------------------------------------


class HttpDocumentsClient:
    """Adaptador sobre `agent_core_app_api.api.internal.*`. Traduce errores de red/HTTP a `DocumentsClientError`."""

    def __init__(self, internal_client: Any) -> None:
        # `internal_client` es el `InternalApiClient` de agent_core_internal_client (mismo patron que HttpFinanceSource).
        self._api = internal_client

    @property
    def _client(self) -> Any:
        return self._api._client

    @staticmethod
    def _network_error(exc: Exception, what: str) -> DocumentsClientError:
        return DocumentsClientError(f"Fallo de red o respuesta inesperada de la App API al {what}: {type(exc).__name__}")

    async def claim_jobs(
        self, *, limit: int = 3, job_types: list[JobType] | None = None, worker_id: str | None = None
    ) -> list[DocumentJob]:
        from agent_core_app_api.api.internal import claim_internal_document_jobs as op
        from agent_core_app_api.models import ClaimDocumentJobsDto

        body: dict[str, Any] = {"limit": limit}
        if job_types:
            body["job_types"] = list(job_types)
        if worker_id:
            body["worker_id"] = worker_id[:64]
        what = "reclamar trabajos de documentos"
        try:
            r = await op.asyncio_detailed(client=self._client, body=ClaimDocumentJobsDto.from_dict(body))
        except _TRANSPORT_ERRORS as exc:
            raise self._network_error(exc, what) from exc
        raise_for_documents(r, what)
        if r.parsed is None:
            raise DocumentsClientError(f"Respuesta vacia al {what}")
        return [DocumentJob.model_validate(item.to_dict()) for item in r.parsed.items]

    async def get_download(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> DocumentDownload:
        from agent_core_app_api.api.internal import get_internal_document_download as op

        what = "obtener la URL de descarga"
        try:
            r = await op.asyncio_detailed(tenant_id, document_id, client=self._client)
        except _TRANSPORT_ERRORS as exc:
            raise self._network_error(exc, what) from exc
        raise_for_documents(r, what)
        if r.parsed is None:
            raise DocumentsClientError(f"Respuesta vacia al {what}")
        return DocumentDownload.model_validate(r.parsed.to_dict())

    async def update_classification(
        self, tenant_id: uuid.UUID, document_id: uuid.UUID, update: ClassificationUpdate
    ) -> None:
        from agent_core_app_api.api.internal import update_internal_document_classification as op
        from agent_core_app_api.models import UpdateInternalDocumentClassificationDto

        body = UpdateInternalDocumentClassificationDto.from_dict(update.to_payload())
        what = "guardar la clasificacion"
        try:
            r = await op.asyncio_detailed(tenant_id, document_id, client=self._client, body=body)
        except _TRANSPORT_ERRORS as exc:
            raise self._network_error(exc, what) from exc
        raise_for_documents(r, what)

    async def update_index(self, tenant_id: uuid.UUID, document_id: uuid.UUID, update: IndexUpdate) -> None:
        from agent_core_app_api.api.internal import update_internal_document_index as op
        from agent_core_app_api.models import UpdateInternalDocumentIndexDto

        body = UpdateInternalDocumentIndexDto.from_dict(update.to_payload())
        what = "guardar el estado del indexado"
        try:
            r = await op.asyncio_detailed(tenant_id, document_id, client=self._client, body=body)
        except _TRANSPORT_ERRORS as exc:
            raise self._network_error(exc, what) from exc
        raise_for_documents(r, what)


def build_documents_client(business_client: Any) -> DocumentsClient | None:
    """Solo hay cliente real si el cliente de negocio es el HTTP (con token de servicio)."""
    if business_client is None or not hasattr(business_client, "_api"):
        return None
    return HttpDocumentsClient(business_client._api)
