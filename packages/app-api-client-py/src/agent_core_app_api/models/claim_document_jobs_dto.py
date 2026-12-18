from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.claim_document_jobs_dto_job_types_item import (
    ClaimDocumentJobsDtoJobTypesItem,
)
from ..types import UNSET, Unset

T = TypeVar("T", bound="ClaimDocumentJobsDto")


@_attrs_define
class ClaimDocumentJobsDto:
    """
    Attributes:
        limit (float | Unset):  Default: 3.0. Example: 3.
        job_types (list[ClaimDocumentJobsDtoJobTypesItem] | Unset): Por defecto los tres. Example: ['classify',
            'sync_metadata', 'delete_index'].
        worker_id (str | Unset): Solo para logs. Example: agent-1.
    """

    limit: float | Unset = 3.0
    job_types: list[ClaimDocumentJobsDtoJobTypesItem] | Unset = UNSET
    worker_id: str | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        limit = self.limit

        job_types: list[str] | Unset = UNSET
        if not isinstance(self.job_types, Unset):
            job_types = []
            for job_types_item_data in self.job_types:
                job_types_item = job_types_item_data.value
                job_types.append(job_types_item)

        worker_id = self.worker_id

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update({})
        if limit is not UNSET:
            field_dict["limit"] = limit
        if job_types is not UNSET:
            field_dict["job_types"] = job_types
        if worker_id is not UNSET:
            field_dict["worker_id"] = worker_id

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        limit = d.pop("limit", UNSET)

        _job_types = d.pop("job_types", UNSET)
        job_types: list[ClaimDocumentJobsDtoJobTypesItem] | Unset = UNSET
        if _job_types is not UNSET:
            job_types = []
            for job_types_item_data in _job_types:
                job_types_item = ClaimDocumentJobsDtoJobTypesItem(job_types_item_data)

                job_types.append(job_types_item)

        worker_id = d.pop("worker_id", UNSET)

        claim_document_jobs_dto = cls(
            limit=limit,
            job_types=job_types,
            worker_id=worker_id,
        )

        claim_document_jobs_dto.additional_properties = d
        return claim_document_jobs_dto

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
