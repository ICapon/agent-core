from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.update_internal_document_index_dto_error_code import (
    UpdateInternalDocumentIndexDtoErrorCode,
)
from ..models.update_internal_document_index_dto_index_status import (
    UpdateInternalDocumentIndexDtoIndexStatus,
)
from ..types import UNSET, Unset

T = TypeVar("T", bound="UpdateInternalDocumentIndexDto")


@_attrs_define
class UpdateInternalDocumentIndexDto:
    """
    Attributes:
        claim_id (UUID):  Example: 5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f.
        index_status (UpdateInternalDocumentIndexDtoIndexStatus): `indexed` tras indexar o tras `sync_metadata`;
            `purged` tras borrar los chunks; `failed` si el indexado fallo (no toca la clasificacion). Example: indexed.
        chunk_count (float | Unset): Requerido con `indexed`. Example: 12.
        error_code (UpdateInternalDocumentIndexDtoErrorCode | Unset): Solo con `failed`. Default:
            UpdateInternalDocumentIndexDtoErrorCode.INDEXING_FAILED.
        error_detail (str | Unset): Solo con `failed`; mensaje corto sin contenido del documento.
        retryable (bool | Unset): Solo con `failed`: reintentar solo el indexado con backoff mientras queden intentos.
            Default: False.
        retry_after_seconds (float | Unset): Solo con `failed` + `retryable`: reentrega el indexado tras esa cantidad de
            segundos (en lugar del backoff) sin contar intento. Example: 3600.
    """

    claim_id: UUID
    index_status: UpdateInternalDocumentIndexDtoIndexStatus
    chunk_count: float | Unset = UNSET
    error_code: UpdateInternalDocumentIndexDtoErrorCode | Unset = (
        UpdateInternalDocumentIndexDtoErrorCode.INDEXING_FAILED
    )
    error_detail: str | Unset = UNSET
    retryable: bool | Unset = False
    retry_after_seconds: float | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        claim_id = str(self.claim_id)

        index_status = self.index_status.value

        chunk_count = self.chunk_count

        error_code: str | Unset = UNSET
        if not isinstance(self.error_code, Unset):
            error_code = self.error_code.value

        error_detail = self.error_detail

        retryable = self.retryable

        retry_after_seconds = self.retry_after_seconds

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "claim_id": claim_id,
                "index_status": index_status,
            }
        )
        if chunk_count is not UNSET:
            field_dict["chunk_count"] = chunk_count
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
        d = dict(src_dict)
        claim_id = UUID(d.pop("claim_id"))

        index_status = UpdateInternalDocumentIndexDtoIndexStatus(d.pop("index_status"))

        chunk_count = d.pop("chunk_count", UNSET)

        _error_code = d.pop("error_code", UNSET)
        error_code: UpdateInternalDocumentIndexDtoErrorCode | Unset
        if isinstance(_error_code, Unset):
            error_code = UNSET
        else:
            error_code = UpdateInternalDocumentIndexDtoErrorCode(_error_code)

        error_detail = d.pop("error_detail", UNSET)

        retryable = d.pop("retryable", UNSET)

        retry_after_seconds = d.pop("retry_after_seconds", UNSET)

        update_internal_document_index_dto = cls(
            claim_id=claim_id,
            index_status=index_status,
            chunk_count=chunk_count,
            error_code=error_code,
            error_detail=error_detail,
            retryable=retryable,
            retry_after_seconds=retry_after_seconds,
        )

        update_internal_document_index_dto.additional_properties = d
        return update_internal_document_index_dto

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
