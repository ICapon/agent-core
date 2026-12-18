from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="ReviewTypeDto")


@_attrs_define
class ReviewTypeDto:
    """
    Attributes:
        count (float):  Example: 4.
        avg_rating (float | None):  Example: 4.5.
        review_type (None | str):  Example: Delivery.
    """

    count: float
    avg_rating: float | None
    review_type: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        count = self.count

        avg_rating: float | None
        avg_rating = self.avg_rating

        review_type: None | str
        review_type = self.review_type

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "count": count,
                "avg_rating": avg_rating,
                "review_type": review_type,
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

        def _parse_review_type(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        review_type = _parse_review_type(d.pop("review_type"))

        review_type_dto = cls(
            count=count,
            avg_rating=avg_rating,
            review_type=review_type,
        )

        review_type_dto.additional_properties = d
        return review_type_dto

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
