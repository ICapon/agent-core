from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.document_category import DocumentCategory
from ..models.internal_document_dto_classification_status import (
    InternalDocumentDtoClassificationStatus,
)

if TYPE_CHECKING:
    from ..models.document_extracted_meta_dto import DocumentExtractedMetaDto


T = TypeVar("T", bound="InternalDocumentDto")


@_attrs_define
class InternalDocumentDto:
    """
    Attributes:
        media_asset_id (UUID): Id del documento (= `document_id`). Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        tenant_id (UUID): Igual a `organization_id`. Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        restaurant_id (None | UUID):
        title (None | str):  Example: Factura Su Karne diciembre.
        category (DocumentCategory | None):  Example: supplier_invoice.
        doc_type (None | str):  Example: factura.
        period_from (None | str):  Example: 2026-12-01.
        period_to (None | str):  Example: 2026-12-31.
        vendor (None | str):  Example: Su Karne SA de CV.
        amount (None | str): Decimal como string. Example: 1884.00.
        currency (None | str):  Example: MXN.
        classification_status (InternalDocumentDtoClassificationStatus):  Example: classified.
        classification_confidence (float | None): 0 a 1. Example: 0.93.
        extracted_meta (DocumentExtractedMetaDto):
        created_by (None | UUID): Usuario que subio el documento.
        created_at (str):  Example: 2026-12-06T18:00:01.000Z.
    """

    media_asset_id: UUID
    tenant_id: UUID
    restaurant_id: None | UUID
    title: None | str
    category: DocumentCategory | None
    doc_type: None | str
    period_from: None | str
    period_to: None | str
    vendor: None | str
    amount: None | str
    currency: None | str
    classification_status: InternalDocumentDtoClassificationStatus
    classification_confidence: float | None
    extracted_meta: DocumentExtractedMetaDto
    created_by: None | UUID
    created_at: str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        media_asset_id = str(self.media_asset_id)

        tenant_id = str(self.tenant_id)

        restaurant_id: None | str
        if isinstance(self.restaurant_id, UUID):
            restaurant_id = str(self.restaurant_id)
        else:
            restaurant_id = self.restaurant_id

        title: None | str
        title = self.title

        category: None | str
        if isinstance(self.category, DocumentCategory):
            category = self.category.value
        else:
            category = self.category

        doc_type: None | str
        doc_type = self.doc_type

        period_from: None | str
        period_from = self.period_from

        period_to: None | str
        period_to = self.period_to

        vendor: None | str
        vendor = self.vendor

        amount: None | str
        amount = self.amount

        currency: None | str
        currency = self.currency

        classification_status = self.classification_status.value

        classification_confidence: float | None
        classification_confidence = self.classification_confidence

        extracted_meta = self.extracted_meta.to_dict()

        created_by: None | str
        if isinstance(self.created_by, UUID):
            created_by = str(self.created_by)
        else:
            created_by = self.created_by

        created_at = self.created_at

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "media_asset_id": media_asset_id,
                "tenant_id": tenant_id,
                "restaurant_id": restaurant_id,
                "title": title,
                "category": category,
                "doc_type": doc_type,
                "period_from": period_from,
                "period_to": period_to,
                "vendor": vendor,
                "amount": amount,
                "currency": currency,
                "classification_status": classification_status,
                "classification_confidence": classification_confidence,
                "extracted_meta": extracted_meta,
                "created_by": created_by,
                "created_at": created_at,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.document_extracted_meta_dto import DocumentExtractedMetaDto

        d = dict(src_dict)
        media_asset_id = UUID(d.pop("media_asset_id"))

        tenant_id = UUID(d.pop("tenant_id"))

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

        def _parse_doc_type(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        doc_type = _parse_doc_type(d.pop("doc_type"))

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

        def _parse_vendor(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        vendor = _parse_vendor(d.pop("vendor"))

        def _parse_amount(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        amount = _parse_amount(d.pop("amount"))

        def _parse_currency(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        currency = _parse_currency(d.pop("currency"))

        classification_status = InternalDocumentDtoClassificationStatus(
            d.pop("classification_status")
        )

        def _parse_classification_confidence(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        classification_confidence = _parse_classification_confidence(
            d.pop("classification_confidence")
        )

        extracted_meta = DocumentExtractedMetaDto.from_dict(d.pop("extracted_meta"))

        def _parse_created_by(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                created_by_type_0 = UUID(data)

                return created_by_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        created_by = _parse_created_by(d.pop("created_by"))

        created_at = d.pop("created_at")

        internal_document_dto = cls(
            media_asset_id=media_asset_id,
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            title=title,
            category=category,
            doc_type=doc_type,
            period_from=period_from,
            period_to=period_to,
            vendor=vendor,
            amount=amount,
            currency=currency,
            classification_status=classification_status,
            classification_confidence=classification_confidence,
            extracted_meta=extracted_meta,
            created_by=created_by,
            created_at=created_at,
        )

        internal_document_dto.additional_properties = d
        return internal_document_dto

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
