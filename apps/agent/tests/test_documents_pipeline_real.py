"""Flujo completo REAL del pipeline de documentos (KAN-320 F3b): App API viva + S3 local + worker del agente.

    upload (presignado a S3) -> completeMediaUpload -> worker (HttpDocumentsClient real, extractor real, indexador real
    sobre pgvector, LLM y embeddings falsos) -> estado en la API publica + chunks en `agent.document_chunks`.

Solo el LLM (clasificador por palabras clave) y los embeddings (bag-of-words) son falsos. Se salta sin las variables:

    CONTRACT_API_URL=http://localhost:8100 CONTRACT_SERVICE_TOKEN=<token> pnpm nx run agent:contract

La App API necesita S3 (`pnpm s3:up`, SeaweedFS en :8333) con `S3_BUCKET`/`S3_ENDPOINT`/`S3_FORCE_PATH_STYLE=true` y
`AGENT_CORE_SERVICE_TOKEN` igual que `CONTRACT_SERVICE_TOKEN`. Los chunks se escriben en la BD de test del agente.
"""

import os
import uuid

import httpx
import pytest
from agent_core_internal_client import InternalApiClient
from sqlalchemy import text

from agent_core.documents.classifier.fake import KeywordClassifierLLM
from agent_core.documents.integration import ChunkIndexer, load_extractor
from agent_core.documents.types import VisionOcr
from agent_core.documents.vision import FakeVisionOcr
from agent_core.documents.worker import WorkerDeps, run_documents_worker_once
from agent_core.services.documents_client import HttpDocumentsClient
from agent_core.services.embeddings import FakeEmbeddingProvider

API_URL = os.environ.get("CONTRACT_API_URL", "").rstrip("/")
SERVICE_TOKEN = os.environ.get("CONTRACT_SERVICE_TOKEN", "contract-service-token")

INVOICE = (
    "FACTURA A-1234\nProveedor: Su Karne SA de CV\nFolio fiscal UUID 5F0C1E2A\nRFC SKA010101AAA\nCFDI de ingreso\n"
    "Subtotal 1,624.14\nIVA 259.86\nTotal: $1,884.00\nVencimiento 2026-12-31\n"
)

pytestmark = pytest.mark.contract


def unique_invoice() -> bytes:
    """La API rechaza duplicados por sha256 dentro de la organizacion: cada subida lleva una referencia propia."""
    return f"{INVOICE}Referencia interna {uuid.uuid4()}\n".encode()


_SESSION: dict = {}


class Env:
    """Sesion autenticada contra la App API publica + cliente interno real + worker."""

    def __init__(self, http: httpx.AsyncClient, org_id: str, session_factory) -> None:
        self.http, self.org_id, self.sf = http, org_id, session_factory
        self.base = f"/api/v1/organizations/{org_id}"

    async def upload(self, content: bytes, *, filename="factura.txt", mime="text/plain", kind="finance_document") -> str:
        r = await self.http.post(
            f"{self.base}/media/uploads",
            json={"kind": kind, "content_type": mime, "size_bytes": len(content), "filename": filename},
        )
        assert r.status_code == 201, r.text
        up = r.json()
        async with httpx.AsyncClient() as s3:
            put = await s3.post(up["url"], data=up["fields"], files={"file": (filename, content, mime)})
        assert put.status_code in (200, 201, 204), put.text
        done = await self.http.post(f"{self.base}/media/{up['asset_id']}/complete")
        assert done.status_code == 200, done.text
        return up["asset_id"]

    async def document(self, doc_id: str) -> dict:
        r = await self.http.get(f"{self.base}/documents/{doc_id}")
        assert r.status_code == 200, r.text
        return r.json()

    async def chunks(self, doc_id: str) -> list[dict]:
        async with self.sf() as session:
            rows = await session.execute(
                text("SELECT category, title, text FROM agent.document_chunks WHERE document_id = :d ORDER BY chunk_index"),
                {"d": uuid.UUID(doc_id)},
            )
            return [dict(r._mapping) for r in rows]

    def deps(self, client: HttpDocumentsClient, vision: VisionOcr | None = None) -> WorkerDeps:
        return WorkerDeps(
            client=client,
            llm=KeywordClassifierLLM(),
            extractor=load_extractor(),
            indexer=ChunkIndexer(self.sf, FakeEmbeddingProvider()),
            vision=vision or FakeVisionOcr(),
            batch=10,
        )

    async def drain(self, deps: WorkerDeps, rounds: int = 3) -> int:
        total = 0
        for _ in range(rounds):
            total += await run_documents_worker_once(deps)
        return total


@pytest.fixture
async def env(app):
    if not API_URL:
        pytest.skip("CONTRACT_API_URL no definida: levanta la App API (con S3 local) y exporta CONTRACT_API_URL")
    async with httpx.AsyncClient(base_url=API_URL, timeout=20) as http:
        try:
            (await http.get("/api/v1/health")).raise_for_status()
        except httpx.HTTPError as exc:
            pytest.skip(f"App API no accesible en {API_URL}: {exc}")
        if not _SESSION:  # el registro tiene rate limit: una sola cuenta por proceso de test
            email = f"pipeline-{uuid.uuid4().hex[:10]}@example.com"
            r = await http.post("/api/v1/auth/register", json={"name": "Pipeline", "email": email, "password": "Passw0rd!x"})
            assert r.status_code == 201, r.text
            orgs = (await http.get("/api/v1/organizations")).json()
            items = orgs["items"] if isinstance(orgs, dict) else orgs
            _SESSION.update(cookies=dict(http.cookies), org_id=items[0]["id"])
        http.cookies.update(_SESSION["cookies"])
        yield Env(http, _SESSION["org_id"], app.state.session_factory)


@pytest.fixture
async def real_client():
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as c:
        yield HttpDocumentsClient(c)


async def test_upload_classify_index_edit_and_delete_against_the_real_api(env, real_client):
    doc_id = await env.upload(unique_invoice())
    assert (await env.document(doc_id))["classification_status"] == "pending"
    deps = env.deps(real_client)

    assert await env.drain(deps) >= 1
    doc = await env.document(doc_id)
    assert doc["classification_status"] in ("classified", "needs_review")
    assert doc["category"] == "supplier_invoice" and doc["classified_by"] == "ai"
    assert doc["index_status"] == "indexed" and doc["error_code"] is None
    chunks = await env.chunks(doc_id)
    assert chunks and "Su Karne" in chunks[0]["text"]
    # needs_review -> category None en el indice; classified -> la categoria
    assert chunks[0]["category"] == (None if doc["classification_status"] == "needs_review" else "supplier_invoice")

    # El usuario confirma y edita el titulo -> sync_metadata rellena categoria/titulo sin re-embeddings.
    r = await env.http.post(f"{env.base}/documents/{doc_id}/confirm", json={"title": "Factura Su Karne"})
    assert r.status_code == 200, r.text
    assert (await env.document(doc_id))["index_status"] == "sync_pending"
    await env.drain(deps)
    assert (await env.document(doc_id))["index_status"] == "indexed"
    synced = await env.chunks(doc_id)
    assert {c["category"] for c in synced} == {"supplier_invoice"} and {c["title"] for c in synced} == {"Factura Su Karne"}

    # Borrado -> purge_pending -> delete_index -> chunks fuera.
    assert (await env.http.delete(f"{env.base}/documents/{doc_id}")).status_code == 204
    await env.drain(deps)
    assert await env.chunks(doc_id) == []


async def test_corrupt_pdf_fails_without_retry_and_without_text_in_error(env, real_client):
    doc_id = await env.upload(b"%PDF-1.4 esto no es un pdf valido", filename="roto.pdf", mime="application/pdf")
    await env.drain(env.deps(real_client))
    doc = await env.document(doc_id)
    assert doc["classification_status"] == "failed" and doc["error_code"] in ("corrupt_file", "extraction_failed")
    assert await env.chunks(doc_id) == []


async def test_user_edit_while_pending_is_not_lost_and_document_gets_indexed(env, real_client):
    """Enmienda 3 contra la API real: el usuario edita antes de que el worker clasifique."""
    doc_id = await env.upload(unique_invoice())
    r = await env.http.patch(f"{env.base}/documents/{doc_id}", json={"title": "Titulo del usuario"})
    assert r.status_code == 200, r.text
    deps = env.deps(real_client)
    await env.drain(deps, rounds=3)
    doc = await env.document(doc_id)
    chunks = await env.chunks(doc_id)
    assert doc["title"] == "Titulo del usuario" and doc["classified_by"] == "user"
    assert chunks and {c["category"] for c in chunks} == {None}  # sin categoria hasta que se confirme (enmienda 4)
    assert doc["classification_status"] == "needs_review" and doc["index_status"] == "indexed"


async def test_reindex_after_index_failure_does_not_call_the_llm(env, real_client):
    """Enmienda 2 de punta a punta: el embedding falla -> `index failed` -> el job se reentrega y solo reindexa."""
    from agent_core.services.embeddings import EmbeddingError

    doc_id = await env.upload(unique_invoice())
    deps = env.deps(real_client)
    real_provider = deps.indexer._provider  # type: ignore[attr-defined]

    class Boom(FakeEmbeddingProvider):
        async def embed_documents(self, texts):
            raise EmbeddingError("proveedor caido")

    deps.indexer._provider = Boom()  # type: ignore[attr-defined]
    await env.drain(deps, rounds=1)
    doc = await env.document(doc_id)
    assert doc["classification_status"] in ("classified", "needs_review")  # la clasificacion NO se pierde
    assert doc["index_status"] == "none" and doc["error_code"] == "indexing_failed"

    # El backoff vence el lease: lo adelantamos en la BD de la API para no esperar 30 s.
    import asyncpg

    conn = await asyncpg.connect(os.environ.get("CONTRACT_API_DB_URL", "postgresql://agent_core:agent_core@localhost:5442/agent_core_wiring"))
    try:
        await conn.execute("UPDATE documents SET job_locked_until = now() - interval '1 second' WHERE media_asset_id = $1", uuid.UUID(doc_id))
    finally:
        await conn.close()

    deps.indexer._provider = real_provider  # type: ignore[attr-defined]
    patched: list[str] = []
    original = real_client.update_classification

    async def spy(tenant_id, document_id, update):
        patched.append(str(document_id))  # otros documentos pendientes de la BD compartida tambien pasan por aqui
        return await original(tenant_id, document_id, update)

    real_client.update_classification = spy  # type: ignore[method-assign]
    await env.drain(deps, rounds=1)
    assert doc_id not in patched  # sin LLM ni PATCH de clasificacion para este documento
    doc = await env.document(doc_id)
    assert doc["index_status"] == "indexed"
    assert await env.chunks(doc_id)


async def test_daily_quota_defers_without_consuming_attempts_until_quota_is_available(env, real_client):
    """Enmienda `quota_exceeded`: un tenant sin cupo no llega a `failed/max_attempts` por mucho que se reclame."""
    import asyncpg

    from agent_core.repositories.document_usage import MemoryUsageStore

    doc_id = await env.upload(unique_invoice())
    deps = env.deps(real_client)
    deps.usage, deps.max_documents_per_day = MemoryUsageStore(documents=5), 5  # cupo agotado
    conn = await asyncpg.connect(os.environ.get("CONTRACT_API_DB_URL", "postgresql://agent_core:agent_core@localhost:5442/agent_core_wiring"))
    try:
        for _ in range(7):  # mas que DOCUMENTS_JOB_MAX_ATTEMPTS (5)
            await env.drain(deps, rounds=1)
            doc = await env.document(doc_id)
            assert doc["classification_status"] == "pending" and doc["error_code"] == "quota_exceeded", doc
            row = await conn.fetchrow(
                "SELECT job_attempts, job_next_attempt_at > now() + interval '5 minutes' AS deferred FROM documents WHERE media_asset_id = $1",
                uuid.UUID(doc_id),
            )
            assert row["job_attempts"] == 0 and row["deferred"]
            await conn.execute("UPDATE documents SET job_next_attempt_at = NULL WHERE media_asset_id = $1", uuid.UUID(doc_id))
    finally:
        await conn.close()

    deps.usage = MemoryUsageStore()  # ya hay cupo (dia nuevo)
    await env.drain(deps)
    doc = await env.document(doc_id)
    assert doc["classification_status"] in ("classified", "needs_review") and doc["index_status"] == "indexed"
    assert doc["error_code"] is None


async def test_xls_upload_extract_classify_index_against_the_real_api(env, real_client):
    """KAN-324: un .xls real (OLE2) pasa el inspector de la API, se extrae con xlrd y se clasifica/indexa (LLM falso)."""
    from pathlib import Path

    data = (Path(__file__).parent / "fixtures" / "documents" / "sales_report.xls").read_bytes()
    data += b"\x00" * (uuid.uuid4().int % 512 + 1)  # relleno tras el último sector: sha256 único, el libro sigue válido
    doc_id = await env.upload(data, filename="ventas.xls", mime="application/vnd.ms-excel", kind="report")
    assert (await env.document(doc_id))["media"]["content_type"] == "application/vnd.ms-excel"
    await env.drain(env.deps(real_client))
    doc = await env.document(doc_id)
    assert doc["classification_status"] in ("classified", "needs_review") and doc["category"] == "sales_report"
    assert doc["index_status"] == "indexed"
    assert await env.chunks(doc_id)
