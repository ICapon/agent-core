from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.document_job_conflict_response_dto_code import (
    DocumentJobConflictResponseDtoCode,
)

T = TypeVar("T", bound="DocumentJobConflictResponseDto")


@_attrs_define
class DocumentJobConflictResponseDto:
    """
    Attributes:
        detail (str): Mensaje legible del error. Example: El claim ya no es el vigente.
        code (DocumentJobConflictResponseDtoCode): Token estable del conflicto. Example: claim_mismatch.
    """

    detail: str
    code: DocumentJobConflictResponseDtoCode
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        detail = self.detail

        code = self.code.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "detail": detail,
                "code": code,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        detail = d.pop("detail")

        code = DocumentJobConflictResponseDtoCode(d.pop("code"))

        document_job_conflict_response_dto = cls(
            detail=detail,
            code=code,
        )

        document_job_conflict_response_dto.additional_properties = d
        return document_job_conflict_response_dto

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
