"""Contrato agente -> API interna de documentos (KAN-320, contrato seccion 3.2).

Dos capas:
1. Siempre (sin red): el fake y el adaptador cumplen el Protocolo `DocumentsClient`, los payloads respetan las claves de
   los DTO del contrato y la traduccion de errores HTTP es la esperada.
2. `-m contract` (se salta sin `CONTRACT_API_URL`): `HttpDocumentsClient` contra la App API real (rama de A mergeada):
        CONTRACT_API_URL=http://localhost:8100 CONTRACT_SERVICE_TOKEN=<token> pnpm nx run agent:contract
   Valida claim vacio (200 + items), 404 de ids inexistentes y 422/404 de cuerpos invalidos.
"""

import inspect
import os
import uuid

import httpx
import pytest
from documents_fakes import FakeDocumentsClient
from agent_core_internal_client import InternalApiClient

from agent_core.services.documents_client import (
    ClassificationUpdate,
    DocumentConflict,
    DocumentNotFound,
    DocumentsClient,
    DocumentsClientError,
    HttpDocumentsClient,
    IndexUpdate,
    build_documents_client,
    raise_for_documents,
)

API_URL = os.environ.get("CONTRACT_API_URL", "").rstrip("/")
SERVICE_TOKEN = os.environ.get("CONTRACT_SERVICE_TOKEN", "contract-service-token")

# Claves exactas de los DTO del contrato (seccion 3.2).
CLASSIFICATION_KEYS = {
    "claim_id", "classification_status", "category", "doc_type", "title", "period_from", "period_to", "vendor", "amount",
    "currency", "classification_confidence", "extracted_meta", "error_code", "error_detail", "retryable",
    "retry_after_seconds",
}
INDEX_KEYS = {"claim_id", "index_status", "chunk_count", "error_code", "error_detail", "retryable", "retry_after_seconds"}
JOB_KEYS = {
    "job_type", "claim_id", "lease_expires_at", "attempt", "tenant_id", "document_id", "restaurant_id", "kind",
    "content_type", "size_bytes", "original_filename", "checksum_sha256", "title", "category", "period_from",
    "period_to", "classification_status",
}


def _public_methods(cls) -> dict[str, inspect.Signature]:
    return {n: inspect.signature(f) for n, f in inspect.getmembers(cls, inspect.isfunction) if not n.startswith("_")}


def test_fake_and_http_adapter_implement_the_protocol():
    expected = {n for n in vars(DocumentsClient) if not n.startswith("_")}
    assert expected == {"claim_jobs", "get_download", "update_classification", "update_index"}
    for impl in (FakeDocumentsClient, HttpDocumentsClient):
        methods = _public_methods(impl)
        for name in expected:
            assert name in methods, f"{impl.__name__} no implementa {name}"
            for p in ("tenant_id", "document_id"):
                if p in inspect.signature(getattr(DocumentsClient, name)).parameters:
                    assert p in methods[name].parameters


def test_payloads_only_use_contract_keys():
    cid = uuid.uuid4()
    failed = ClassificationUpdate(claim_id=cid, classification_status="failed", error_code="corrupt_file", retryable=False)
    assert set(failed.to_payload()) <= CLASSIFICATION_KEYS
    ok = ClassificationUpdate(
        claim_id=cid, classification_status="classified", category="payroll", amount="10.00", currency="MXN",
        classification_confidence=0.9, period_from="2026-12-01", extracted_meta={"a": 1},
    )
    payload = ok.to_payload()
    assert set(payload) <= CLASSIFICATION_KEYS and payload["claim_id"] == str(cid) and payload["period_from"] == "2026-12-01"
    assert set(IndexUpdate(claim_id=cid, index_status="purged").to_payload()) <= INDEX_KEYS
    assert IndexUpdate(claim_id=cid, index_status="indexed", chunk_count=0).to_payload()["chunk_count"] == 0
    failed_idx = IndexUpdate(claim_id=cid, index_status="failed", error_code="indexing_failed", retryable=True).to_payload()
    assert set(failed_idx) <= INDEX_KEYS and failed_idx["retryable"] is True


def test_job_model_matches_contract_dto():
    from agent_core.services.documents_client import DocumentJob

    assert set(DocumentJob.model_fields) == JOB_KEYS


class _Resp:
    def __init__(self, status: int, body: bytes = b"{}") -> None:
        self.status_code, self.content = status, body


@pytest.mark.parametrize("status", [200, 201, 204])
def test_success_statuses_pass(status):
    raise_for_documents(_Resp(status), "x")


def test_error_translation():
    with pytest.raises(DocumentNotFound):
        raise_for_documents(_Resp(404), "x")
    with pytest.raises(DocumentConflict) as ei:
        raise_for_documents(_Resp(409, b'{"message":"claim_mismatch: claim vencido"}'), "x")
    assert ei.value.code == "claim_mismatch"
    with pytest.raises(DocumentConflict) as ei:
        raise_for_documents(_Resp(409, b'{"code":"document_edited","message":"editado"}'), "x")
    assert ei.value.code == "document_edited"
    with pytest.raises(DocumentConflict) as ei:
        raise_for_documents(_Resp(409, b"no json"), "x")
    assert ei.value.code == "conflict"
    for status in (401, 403, 422, 500):
        with pytest.raises(DocumentsClientError):
            raise_for_documents(_Resp(status, b'{"message":["campo invalido","otro"]}'), "x")


def test_build_documents_client_requires_http_business_client():
    assert build_documents_client(None) is None
    assert build_documents_client(object()) is None

    class Biz:
        _api = object()

    assert isinstance(build_documents_client(Biz()), HttpDocumentsClient)


def _mock_client(handler):
    import httpx2

    return HttpDocumentsClient(InternalApiClient("http://api.test", "tok", transport=httpx2.MockTransport(handler)))


async def test_http_adapter_claim_accepts_null_category_and_sends_service_token():
    """Regresion: un job sin categoria (`category: null`) se parsea con el cliente generado (enum nullable)."""
    import httpx2

    seen: dict = {}

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen["token"], seen["path"], seen["body"] = request.headers.get("X-Service-Token"), request.url.path, request.read()
        job = {
            "job_type": "classify", "claim_id": str(uuid.uuid4()), "lease_expires_at": "2026-12-06T18:00:00.000Z",
            "attempt": 1, "tenant_id": str(uuid.uuid4()), "document_id": str(uuid.uuid4()), "restaurant_id": None,
            "kind": "finance_document", "content_type": "text/plain", "size_bytes": 10, "original_filename": "a.txt",
            "checksum_sha256": None, "title": None, "category": None, "period_from": None, "period_to": None,
            "classification_status": "pending",
        }
        return httpx2.Response(200, json={"items": [job]})

    jobs = await _mock_client(handler).claim_jobs(limit=2, job_types=["classify"], worker_id="w")
    assert jobs[0].category is None and jobs[0].classification_status == "pending"
    assert seen["token"] == "tok" and seen["path"] == "/internal/documents/jobs/claim"
    assert b'"limit":2' in seen["body"].replace(b" ", b"")


async def test_http_adapter_maps_409_code_404_and_network_errors():
    import httpx2

    tenant, doc = uuid.uuid4(), uuid.uuid4()
    upd = ClassificationUpdate(claim_id=uuid.uuid4(), classification_status="needs_review", category="other")

    def conflict(_r):
        return httpx2.Response(409, json={"detail": "El usuario edito", "code": "document_edited"})

    with pytest.raises(DocumentConflict) as ei:
        await _mock_client(conflict).update_classification(tenant, doc, upd)
    assert ei.value.code == "document_edited"
    with pytest.raises(DocumentNotFound):
        await _mock_client(lambda _r: httpx2.Response(404, json={"detail": "no"})).get_download(tenant, doc)

    def boom(_r):
        raise httpx2.ConnectError("sin red")

    with pytest.raises(DocumentsClientError):
        await _mock_client(boom).update_index(tenant, doc, IndexUpdate(claim_id=uuid.uuid4(), index_status="purged"))
    ok = await _mock_client(lambda _r: httpx2.Response(204)).update_index(
        tenant, doc, IndexUpdate(claim_id=uuid.uuid4(), index_status="failed", error_code="indexing_failed", retryable=True)
    )
    assert ok is None


# --- Contra la App API real (rama de A) -----------------------------------------------------------------------------


@pytest.fixture
async def real_client():
    if not API_URL:
        pytest.skip("CONTRACT_API_URL no definida: levanta la App API (pnpm nx dev api) y exporta CONTRACT_API_URL")
    try:
        httpx.get(f"{API_URL}/api/v1/health", timeout=3).raise_for_status()  # noqa: ASYNC210
    except httpx.HTTPError as exc:
        pytest.skip(f"App API no accesible en {API_URL}: {exc}")
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as c:
        yield HttpDocumentsClient(c)


@pytest.mark.contract
async def test_real_claim_returns_a_list(real_client):
    jobs = await real_client.claim_jobs(limit=1, job_types=["delete_index"], worker_id="contract-test")
    assert isinstance(jobs, list)  # vacia o con jobs de otros tests; lo importante es el shape (DocumentJobListDto)


@pytest.mark.contract
async def test_real_unknown_document_is_not_found(real_client):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    with pytest.raises(DocumentNotFound):
        await real_client.get_download(tenant, doc)
    with pytest.raises(DocumentNotFound):
        await real_client.update_classification(
            tenant, doc, ClassificationUpdate(claim_id=uuid.uuid4(), classification_status="needs_review", category="other")
        )
    with pytest.raises(DocumentNotFound):
        await real_client.update_index(tenant, doc, IndexUpdate(claim_id=uuid.uuid4(), index_status="purged"))


# --- Lector de documentos (cliente generado) ------------------------------------------------------------------------


def _doc_json(tenant: uuid.UUID, **over):
    base = {
        "media_asset_id": str(uuid.uuid4()), "tenant_id": str(tenant), "restaurant_id": None, "title": "Factura",
        "category": "supplier_invoice", "doc_type": "factura", "period_from": "2026-12-01", "period_to": None,
        "vendor": "Su Karne", "amount": "1884.00", "currency": "MXN", "classification_status": "classified",
        "classification_confidence": 0.93, "extracted_meta": {"reasons": ["RFC"]}, "created_by": None,
        "created_at": "2026-12-06T18:00:01.000Z",
    }
    base.update(over)
    return base


async def test_http_reader_uses_generated_client_with_filters_and_null_category():
    import httpx2

    from agent_core.services.documents_reader import HttpDocumentsReader

    tenant = uuid.uuid4()
    seen: dict = {}

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen["path"], seen["params"], seen["token"] = request.url.path, dict(request.url.params), request.headers.get("X-Service-Token")
        return httpx2.Response(200, json={"items": [_doc_json(tenant), _doc_json(tenant, category=None, classification_status="pending")], "total": 2})

    reader = HttpDocumentsReader(InternalApiClient("http://api.test", "tok", transport=httpx2.MockTransport(handler)))
    page = await reader.list_documents(tenant, category="supplier_invoice", status="classified", limit=500)
    assert page.total == 2 and page.items[1].category is None and page.items[0].amount == "1884.00"
    assert seen["path"] == f"/internal/tenants/{tenant}/documents" and seen["token"] == "tok"
    assert seen["params"]["category"] == "supplier_invoice" and seen["params"]["exclude_sensitive"] == "true"
    assert float(seen["params"]["limit"]) == 50  # tope MAX_PAGE


async def test_http_reader_get_404_is_none_and_5xx_raises():
    import httpx2

    from agent_core.services.documents_reader import DocumentsReaderError, HttpDocumentsReader

    def mk(status, body=None):
        return HttpDocumentsReader(
            InternalApiClient("http://api.test", "tok", transport=httpx2.MockTransport(lambda _r: httpx2.Response(status, json=body or {})))
        )

    tenant, doc = uuid.uuid4(), uuid.uuid4()
    assert await mk(404, {"detail": "no"}).get_document(tenant, doc) is None
    got = await mk(200, _doc_json(tenant)).get_document(tenant, doc)
    assert got is not None and got.vendor == "Su Karne"
    with pytest.raises(DocumentsReaderError):
        await mk(500).get_document(tenant, doc)
    with pytest.raises(DocumentsReaderError):
        await mk(500).list_documents(tenant)


@pytest.mark.contract
async def test_real_reader_unknown_document_and_empty_list():
    if not API_URL:
        pytest.skip("CONTRACT_API_URL no definida")
    from agent_core.services.documents_reader import HttpDocumentsReader

    async with InternalApiClient(API_URL, SERVICE_TOKEN) as c:
        reader = HttpDocumentsReader(c)
        tenant = uuid.uuid4()
        assert await reader.get_document(tenant, uuid.uuid4()) is None
        page = await reader.list_documents(tenant)
        assert page.total == 0 and page.items == []
