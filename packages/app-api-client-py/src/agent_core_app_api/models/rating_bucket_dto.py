from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="RatingBucketDto")


@_attrs_define
class RatingBucketDto:
    """
    Attributes:
        count (float):  Example: 4.
        avg_rating (float | None):  Example: 4.5.
    """

    count: float
    avg_rating: float | None
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        count = self.count

        avg_rating: float | None
        avg_rating = self.avg_rating

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "count": count,
                "avg_rating": avg_rating,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        count = d.pop("count")

        def _parse_avg_rating(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        avg_rating = _parse_avg_rating(d.pop("avg_rating"))

        rating_bucket_dto = cls(
            count=count,
            avg_rating=avg_rating,
        )

        rating_bucket_dto.additional_properties = d
        return rating_bucket_dto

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
