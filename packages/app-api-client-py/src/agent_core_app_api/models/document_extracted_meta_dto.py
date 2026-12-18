from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.document_extracted_meta_dto_suggested_action import (
    DocumentExtractedMetaDtoSuggestedAction,
)
from ..types import UNSET, Unset

if TYPE_CHECKING:
    from ..models.document_extracted_meta_dto_fields import (
        DocumentExtractedMetaDtoFields,
    )


T = TypeVar("T", bound="DocumentExtractedMetaDto")


@_attrs_define
class DocumentExtractedMetaDto:
    """
    Attributes:
        language (str | Unset):  Example: es.
        reasons (list[str] | Unset):  Example: ['Contiene folio fiscal y RFC del emisor'].
        suggested_action (DocumentExtractedMetaDtoSuggestedAction | Unset): Sugerencia; nada se ejecuta solo. Example:
            propose_finance_entry.
        quality_warnings (list[str] | Unset):  Example: ['missing_period'].
        fields (DocumentExtractedMetaDtoFields | Unset):  Example: {'folio': 'A-1042', 'tax_total': '259.31'}.
        sections (float | Unset):  Example: 3.
        truncated (bool | Unset):  Example: False.
        ocr_used (bool | Unset):  Example: False.
        model (str | Unset):  Example: claude-sonnet-5-5.
        prompt_version (str | Unset):  Example: 2026-12-06.1.
    """

    language: str | Unset = UNSET
    reasons: list[str] | Unset = UNSET
    suggested_action: DocumentExtractedMetaDtoSuggestedAction | Unset = UNSET
    quality_warnings: list[str] | Unset = UNSET
    fields: DocumentExtractedMetaDtoFields | Unset = UNSET
    sections: float | Unset = UNSET
    truncated: bool | Unset = UNSET
    ocr_used: bool | Unset = UNSET
    model: str | Unset = UNSET
    prompt_version: str | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        language = self.language

        reasons: list[str] | Unset = UNSET
        if not isinstance(self.reasons, Unset):
            reasons = self.reasons

        suggested_action: str | Unset = UNSET
        if not isinstance(self.suggested_action, Unset):
            suggested_action = self.suggested_action.value

        quality_warnings: list[str] | Unset = UNSET
        if not isinstance(self.quality_warnings, Unset):
            quality_warnings = self.quality_warnings

        fields: dict[str, Any] | Unset = UNSET
        if not isinstance(self.fields, Unset):
            fields = self.fields.to_dict()

        sections = self.sections

        truncated = self.truncated

        ocr_used = self.ocr_used

        model = self.model

        prompt_version = self.prompt_version

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update({})
        if language is not UNSET:
            field_dict["language"] = language
        if reasons is not UNSET:
            field_dict["reasons"] = reasons
        if suggested_action is not UNSET:
            field_dict["suggested_action"] = suggested_action
        if quality_warnings is not UNSET:
            field_dict["quality_warnings"] = quality_warnings
        if fields is not UNSET:
            field_dict["fields"] = fields
        if sections is not UNSET:
            field_dict["sections"] = sections
        if truncated is not UNSET:
            field_dict["truncated"] = truncated
        if ocr_used is not UNSET:
            field_dict["ocr_used"] = ocr_used
        if model is not UNSET:
            field_dict["model"] = model
        if prompt_version is not UNSET:
            field_dict["prompt_version"] = prompt_version

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.document_extracted_meta_dto_fields import (
            DocumentExtractedMetaDtoFields,
        )

        d = dict(src_dict)
        language = d.pop("language", UNSET)

        reasons = cast(list[str], d.pop("reasons", UNSET))

        _suggested_action = d.pop("suggested_action", UNSET)
        suggested_action: DocumentExtractedMetaDtoSuggestedAction | Unset
        if isinstance(_suggested_action, Unset):
            suggested_action = UNSET
        else:
            suggested_action = DocumentExtractedMetaDtoSuggestedAction(
                _suggested_action
            )

        quality_warnings = cast(list[str], d.pop("quality_warnings", UNSET))

        _fields = d.pop("fields", UNSET)
        fields: DocumentExtractedMetaDtoFields | Unset
        if isinstance(_fields, Unset):
            fields = UNSET
        else:
            fields = DocumentExtractedMetaDtoFields.from_dict(_fields)

        sections = d.pop("sections", UNSET)

        truncated = d.pop("truncated", UNSET)

        ocr_used = d.pop("ocr_used", UNSET)

        model = d.pop("model", UNSET)

        prompt_version = d.pop("prompt_version", UNSET)

        document_extracted_meta_dto = cls(
            language=language,
            reasons=reasons,
            suggested_action=suggested_action,
            quality_warnings=quality_warnings,
            fields=fields,
            sections=sections,
            truncated=truncated,
            ocr_used=ocr_used,
            model=model,
            prompt_version=prompt_version,
        )

        document_extracted_meta_dto.additional_properties = d
        return document_extracted_meta_dto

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
