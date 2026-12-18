from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.document_category import DocumentCategory
from ..models.document_error_code import DocumentErrorCode
from ..models.update_internal_document_classification_dto_classification_status import (
    UpdateInternalDocumentClassificationDtoClassificationStatus,
)
from ..types import UNSET, Unset

if TYPE_CHECKING:
    from ..models.document_extracted_meta_dto import DocumentExtractedMetaDto


T = TypeVar("T", bound="UpdateInternalDocumentClassificationDto")


@_attrs_define
class UpdateInternalDocumentClassificationDto:
    """
    Attributes:
        claim_id (UUID):  Example: 5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f.
        classification_status (UpdateInternalDocumentClassificationDtoClassificationStatus):  Example: classified.
        category (DocumentCategory | None | Unset):  Example: supplier_invoice.
        doc_type (None | str | Unset):  Example: factura.
        title (None | str | Unset):  Example: Factura Su Karne diciembre.
        period_from (None | str | Unset):  Example: 2026-12-01.
        period_to (None | str | Unset):  Example: 2026-12-31.
        vendor (None | str | Unset):  Example: Su Karne SA de CV.
        amount (None | str | Unset):  Example: 1884.00.
        currency (None | str | Unset):  Example: MXN.
        classification_confidence (float | None | Unset):  Example: 0.93.
        extracted_meta (DocumentExtractedMetaDto | Unset):
        error_code (DocumentErrorCode | None | Unset): Obligatorio si `classification_status=failed`.
        error_detail (None | str | Unset): Mensaje corto, sin contenido del documento.
        retryable (bool | Unset): Solo con `failed`: reintentar con backoff (30 s x 2^(intentos-1), tope 1 h) mientras
            queden intentos. Default: False.
        retry_after_seconds (float | Unset): Solo con `failed` + `retryable`: aplaza el job esa cantidad de segundos (en
            lugar del backoff exponencial) y NO cuenta como intento (se devuelve el que sumo el claim), por lo que nunca
            termina en `max_attempts`. Para limites diarios (`error_code=quota_exceeded`). Example: 3600.
    """

    claim_id: UUID
    classification_status: UpdateInternalDocumentClassificationDtoClassificationStatus
    category: DocumentCategory | None | Unset = UNSET
    doc_type: None | str | Unset = UNSET
    title: None | str | Unset = UNSET
    period_from: None | str | Unset = UNSET
    period_to: None | str | Unset = UNSET
    vendor: None | str | Unset = UNSET
    amount: None | str | Unset = UNSET
    currency: None | str | Unset = UNSET
    classification_confidence: float | None | Unset = UNSET
    extracted_meta: DocumentExtractedMetaDto | Unset = UNSET
    error_code: DocumentErrorCode | None | Unset = UNSET
    error_detail: None | str | Unset = UNSET
    retryable: bool | Unset = False
    retry_after_seconds: float | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        claim_id = str(self.claim_id)

        classification_status = self.classification_status.value

        category: None | str | Unset
        if isinstance(self.category, Unset):
            category = UNSET
        elif isinstance(self.category, DocumentCategory):
            category = self.category.value
        else:
            category = self.category

        doc_type: None | str | Unset
        if isinstance(self.doc_type, Unset):
            doc_type = UNSET
        else:
            doc_type = self.doc_type

        title: None | str | Unset
        if isinstance(self.title, Unset):
            title = UNSET
        else:
            title = self.title

        period_from: None | str | Unset
        if isinstance(self.period_from, Unset):
            period_from = UNSET
        else:
            period_from = self.period_from

        period_to: None | str | Unset
        if isinstance(self.period_to, Unset):
            period_to = UNSET
        else:
            period_to = self.period_to

        vendor: None | str | Unset
        if isinstance(self.vendor, Unset):
            vendor = UNSET
        else:
            vendor = self.vendor

        amount: None | str | Unset
        if isinstance(self.amount, Unset):
            amount = UNSET
        else:
            amount = self.amount

        currency: None | str | Unset
        if isinstance(self.currency, Unset):
            currency = UNSET
        else:
            currency = self.currency

        classification_confidence: float | None | Unset
        if isinstance(self.classification_confidence, Unset):
            classification_confidence = UNSET
        else:
            classification_confidence = self.classification_confidence

        extracted_meta: dict[str, Any] | Unset = UNSET
        if not isinstance(self.extracted_meta, Unset):
            extracted_meta = self.extracted_meta.to_dict()

        error_code: None | str | Unset
        if isinstance(self.error_code, Unset):
            error_code = UNSET
        elif isinstance(self.error_code, DocumentErrorCode):
            error_code = self.error_code.value
        else:
            error_code = self.error_code

        error_detail: None | str | Unset
        if isinstance(self.error_detail, Unset):
            error_detail = UNSET
        else:
            error_detail = self.error_detail

        retryable = self.retryable

        retry_after_seconds = self.retry_after_seconds

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "claim_id": claim_id,
                "classification_status": classification_status,
            }
        )
        if category is not UNSET:
            field_dict["category"] = category
        if doc_type is not UNSET:
            field_dict["doc_type"] = doc_type
        if title is not UNSET:
            field_dict["title"] = title
        if period_from is not UNSET:
            field_dict["period_from"] = period_from
        if period_to is not UNSET:
            field_dict["period_to"] = period_to
        if vendor is not UNSET:
            field_dict["vendor"] = vendor
        if amount is not UNSET:
            field_dict["amount"] = amount
        if currency is not UNSET:
            field_dict["currency"] = currency
        if classification_confidence is not UNSET:
            field_dict["classification_confidence"] = classification_confidence
        if extracted_meta is not UNSET:
            field_dict["extracted_meta"] = extracted_meta
        if error_code is not UNSET:
            field_dict["error_code"] = error_code
        if error_detail is not UNSET:
            field_dict["error_detail"] = error_detail
        if retryable is not UNSET:
            field_dict["retryable"] = retryable
        if retry_after_seconds is not UNSET:
            field_dict["retry_after_seconds"] = retry_after_seconds

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.document_extracted_meta_dto import DocumentExtractedMetaDto

        d = dict(src_dict)
        claim_id = UUID(d.pop("claim_id"))

        classification_status = (
            UpdateInternalDocumentClassificationDtoClassificationStatus(
                d.pop("classification_status")
            )
        )

        def _parse_category(data: object) -> DocumentCategory | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                category_type_1 = DocumentCategory(data)

                return category_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(DocumentCategory | None | Unset, data)

        category = _parse_category(d.pop("category", UNSET))

        def _parse_doc_type(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        doc_type = _parse_doc_type(d.pop("doc_type", UNSET))

        def _parse_title(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        title = _parse_title(d.pop("title", UNSET))

        def _parse_period_from(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        period_from = _parse_period_from(d.pop("period_from", UNSET))

        def _parse_period_to(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        period_to = _parse_period_to(d.pop("period_to", UNSET))

        def _parse_vendor(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        vendor = _parse_vendor(d.pop("vendor", UNSET))

        def _parse_amount(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        amount = _parse_amount(d.pop("amount", UNSET))

        def _parse_currency(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        currency = _parse_currency(d.pop("currency", UNSET))

        def _parse_classification_confidence(data: object) -> float | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(float | None | Unset, data)

        classification_confidence = _parse_classification_confidence(
            d.pop("classification_confidence", UNSET)
        )

        _extracted_meta = d.pop("extracted_meta", UNSET)
        extracted_meta: DocumentExtractedMetaDto | Unset
        if isinstance(_extracted_meta, Unset):
            extracted_meta = UNSET
        else:
            extracted_meta = DocumentExtractedMetaDto.from_dict(_extracted_meta)

        def _parse_error_code(data: object) -> DocumentErrorCode | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                error_code_type_1 = DocumentErrorCode(data)

                return error_code_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(DocumentErrorCode | None | Unset, data)

        error_code = _parse_error_code(d.pop("error_code", UNSET))

        def _parse_error_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        error_detail = _parse_error_detail(d.pop("error_detail", UNSET))

        retryable = d.pop("retryable", UNSET)

        retry_after_seconds = d.pop("retry_after_seconds", UNSET)

        update_internal_document_classification_dto = cls(
            claim_id=claim_id,
            classification_status=classification_status,
            category=category,
            doc_type=doc_type,
            title=title,
            period_from=period_from,
            period_to=period_to,
            vendor=vendor,
            amount=amount,
            currency=currency,
            classification_confidence=classification_confidence,
            extracted_meta=extracted_meta,
            error_code=error_code,
            error_detail=error_detail,
            retryable=retryable,
            retry_after_seconds=retry_after_seconds,
        )

        update_internal_document_classification_dto.additional_properties = d
        return update_internal_document_classification_dto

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
