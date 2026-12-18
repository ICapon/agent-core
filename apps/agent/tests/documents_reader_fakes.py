# ruff: noqa: C408
"""Fake de `DocumentsReader` (KAN-324): documentos en memoria por tenant; registra las consultas para verificar filtros."""

import uuid
from datetime import date
from typing import Any

from agent_core.services.documents_reader import DocumentPage, DocumentRecord, DocumentsReaderError


def record(tenant: uuid.UUID, **over: Any) -> DocumentRecord:
    base: dict[str, Any] = dict(
        media_asset_id=uuid.uuid4(),
        tenant_id=tenant,
        restaurant_id=None,
        title="Factura Su Karne diciembre",
        category="supplier_invoice",
        doc_type="factura",
        period_from=date(2026, 12, 1),
        period_to=date(2026, 12, 1),
        vendor="Su Karne",
        amount="1884.00",
        currency="MXN",
        classification_status="classified",
        classification_confidence=0.93,
        extracted_meta={"reasons": ["Folio fiscal y RFC"], "fields": {"folio": "A-1042", "tax_total": "259.31"}},
    )
    base.update(over)
    return DocumentRecord.model_validate(base)


class FakeDocumentsReader:
    def __init__(self, *records: DocumentRecord) -> None:
        self.records = list(records)
        self.list_calls: list[dict[str, Any]] = []
        self.get_calls: list[tuple[uuid.UUID, uuid.UUID]] = []
        self.fail: DocumentsReaderError | None = None

    async def get_document(self, tenant_id, document_id):
        self.get_calls.append((tenant_id, document_id))
        if self.fail:
            raise self.fail
        # La API real responde 404 para documentos de otro tenant.
        return next((r for r in self.records if r.media_asset_id == document_id and r.tenant_id == tenant_id), None)

    async def list_documents(self, tenant_id, **kw):
        self.list_calls.append({"tenant_id": tenant_id, **kw})
        if self.fail:
            raise self.fail
        items = [r for r in self.records if r.tenant_id == tenant_id]
        if kw.get("category"):
            items = [r for r in items if r.category == kw["category"]]
        if kw.get("restaurant_id"):
            items = [r for r in items if r.restaurant_id == kw["restaurant_id"]]
        return DocumentPage(items=items[: kw.get("limit", 20)], total=len(items))


class LeakyDocumentsReader(FakeDocumentsReader):
    """Reader defectuoso que devuelve tambien documentos de OTROS tenants y sensibles: las tools deben filtrarlos igual."""

    async def get_document(self, tenant_id, document_id):
        return next((r for r in self.records if r.media_asset_id == document_id), None)

    async def list_documents(self, tenant_id, **kw):
        self.list_calls.append({"tenant_id": tenant_id, **kw})
        return DocumentPage(items=list(self.records), total=len(self.records))
