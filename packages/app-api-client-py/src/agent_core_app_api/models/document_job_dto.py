from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.document_category import DocumentCategory
from ..models.document_job_dto_classification_status import (
    DocumentJobDtoClassificationStatus,
)
from ..models.document_job_dto_job_type import DocumentJobDtoJobType
from ..models.document_job_dto_kind import DocumentJobDtoKind

T = TypeVar("T", bound="DocumentJobDto")


@_attrs_define
class DocumentJobDto:
    """
    Attributes:
        job_type (DocumentJobDtoJobType):  Example: classify.
        claim_id (UUID): Token del claim vigente; se devuelve en cada PATCH. Example:
            5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f.
        lease_expires_at (str):  Example: 2026-12-06T18:15:00.000Z.
        attempt (float): Intentos de clasificacion tras este claim (1..); 1 en los otros tipos de job. Example: 1.
        tenant_id (UUID): Igual a `organization_id`. Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        restaurant_id (None | UUID):
        kind (DocumentJobDtoKind):  Example: finance_document.
        content_type (str):  Example: application/pdf.
        size_bytes (float):  Example: 184320.
        original_filename (None | str):  Example: factura-1042.pdf.
        checksum_sha256 (None | str):  Example: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.
        title (None | str): Metadatos actuales (para `sync_metadata` y como pista). Example: Factura Su Karne diciembre.
        category (DocumentCategory | None):  Example: supplier_invoice.
        period_from (None | str):  Example: 2026-12-01.
        period_to (None | str):  Example: 2026-12-31.
        classification_status (DocumentJobDtoClassificationStatus):  Example: pending.
    """

    job_type: DocumentJobDtoJobType
    claim_id: UUID
    lease_expires_at: str
    attempt: float
    tenant_id: UUID
    document_id: UUID
    restaurant_id: None | UUID
    kind: DocumentJobDtoKind
    content_type: str
    size_bytes: float
    original_filename: None | str
    checksum_sha256: None | str
    title: None | str
    category: DocumentCategory | None
    period_from: None | str
    period_to: None | str
    classification_status: DocumentJobDtoClassificationStatus
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        job_type = self.job_type.value

        claim_id = str(self.claim_id)

        lease_expires_at = self.lease_expires_at

        attempt = self.attempt

        tenant_id = str(self.tenant_id)

        document_id = str(self.document_id)

        restaurant_id: None | str
        if isinstance(self.restaurant_id, UUID):
            restaurant_id = str(self.restaurant_id)
        else:
            restaurant_id = self.restaurant_id

        kind = self.kind.value

        content_type = self.content_type

        size_bytes = self.size_bytes

        original_filename: None | str
        original_filename = self.original_filename

        checksum_sha256: None | str
        checksum_sha256 = self.checksum_sha256

        title: None | str
        title = self.title

        category: None | str
        if isinstance(self.category, DocumentCategory):
            category = self.category.value
        else:
            category = self.category

        period_from: None | str
        period_from = self.period_from

        period_to: None | str
        period_to = self.period_to

        classification_status = self.classification_status.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "job_type": job_type,
                "claim_id": claim_id,
                "lease_expires_at": lease_expires_at,
                "attempt": attempt,
                "tenant_id": tenant_id,
                "document_id": document_id,
                "restaurant_id": restaurant_id,
                "kind": kind,
                "content_type": content_type,
                "size_bytes": size_bytes,
                "original_filename": original_filename,
                "checksum_sha256": checksum_sha256,
                "title": title,
                "category": category,
                "period_from": period_from,
                "period_to": period_to,
                "classification_status": classification_status,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        job_type = DocumentJobDtoJobType(d.pop("job_type"))

        claim_id = UUID(d.pop("claim_id"))

        lease_expires_at = d.pop("lease_expires_at")

        attempt = d.pop("attempt")

        tenant_id = UUID(d.pop("tenant_id"))

        document_id = UUID(d.pop("document_id"))

        def _parse_restaurant_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                restaurant_id_type_0 = UUID(data)

                return restaurant_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        restaurant_id = _parse_restaurant_id(d.pop("restaurant_id"))

        kind = DocumentJobDtoKind(d.pop("kind"))

        content_type = d.pop("content_type")

        size_bytes = d.pop("size_bytes")

        def _parse_original_filename(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        original_filename = _parse_original_filename(d.pop("original_filename"))

        def _parse_checksum_sha256(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        checksum_sha256 = _parse_checksum_sha256(d.pop("checksum_sha256"))

        def _parse_title(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        title = _parse_title(d.pop("title"))

        def _parse_category(data: object) -> DocumentCategory | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                category_type_1 = DocumentCategory(data)

                return category_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(DocumentCategory | None, data)

        category = _parse_category(d.pop("category"))

        def _parse_period_from(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        period_from = _parse_period_from(d.pop("period_from"))

        def _parse_period_to(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        period_to = _parse_period_to(d.pop("period_to"))

        classification_status = DocumentJobDtoClassificationStatus(
            d.pop("classification_status")
        )

        document_job_dto = cls(
            job_type=job_type,
            claim_id=claim_id,
            lease_expires_at=lease_expires_at,
            attempt=attempt,
            tenant_id=tenant_id,
            document_id=document_id,
            restaurant_id=restaurant_id,
            kind=kind,
            content_type=content_type,
            size_bytes=size_bytes,
            original_filename=original_filename,
            checksum_sha256=checksum_sha256,
            title=title,
            category=category,
            period_from=period_from,
            period_to=period_to,
            classification_status=classification_status,
        )

        document_job_dto.additional_properties = d
        return document_job_dto

    @property
    def additional_keys(self) -> list[str]:
        return list(self.additional_properties.keys())

    def __getitem__(self, key: str) -> Any:
        return self.additional_properties[key]

    def __setitem__(self, key: str, value: Any) -> None:
        self.additional_properties[key] = value

    def __delitem__(self, key: str) -> None:
        del self.additional_properties[key]

    def __contains__(self, key: str) -> bool:
        return key in self.additional_properties
