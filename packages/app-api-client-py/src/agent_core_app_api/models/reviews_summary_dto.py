from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.item_rating_dto import ItemRatingDto
    from ..models.rating_bucket_dto import RatingBucketDto
    from ..models.review_type_dto import ReviewTypeDto
    from ..models.reviews_summary_dto_distribution import ReviewsSummaryDtoDistribution


T = TypeVar("T", bound="ReviewsSummaryDto")


@_attrs_define
class ReviewsSummaryDto:
    """
    Attributes:
        from_ (str):  Example: 2026-11-01.
        to (str):  Example: 2026-11-30.
        overall (RatingBucketDto):
        distribution (ReviewsSummaryDtoDistribution): Resenas por estrellas. Example: {'1': 0, '2': 1, '3': 2, '4': 5,
            '5': 12}.
        by_type (list[ReviewTypeDto]):
        items (list[ItemRatingDto]): Calificacion por item, de mas a menos resenas (por defecto 20, max. 50).
    """

    from_: str
    to: str
    overall: RatingBucketDto
    distribution: ReviewsSummaryDtoDistribution
    by_type: list[ReviewTypeDto]
    items: list[ItemRatingDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        from_ = self.from_

        to = self.to

        overall = self.overall.to_dict()

        distribution = self.distribution.to_dict()

        by_type = []
        for by_type_item_data in self.by_type:
            by_type_item = by_type_item_data.to_dict()
            by_type.append(by_type_item)

        items = []
        for items_item_data in self.items:
            items_item = items_item_data.to_dict()
            items.append(items_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "from": from_,
                "to": to,
                "overall": overall,
                "distribution": distribution,
                "by_type": by_type,
                "items": items,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.item_rating_dto import ItemRatingDto
        from ..models.rating_bucket_dto import RatingBucketDto
        from ..models.review_type_dto import ReviewTypeDto
        from ..models.reviews_summary_dto_distribution import (
            ReviewsSummaryDtoDistribution,
        )

        d = dict(src_dict)
        from_ = d.pop("from")

        to = d.pop("to")

        overall = RatingBucketDto.from_dict(d.pop("overall"))

        distribution = ReviewsSummaryDtoDistribution.from_dict(d.pop("distribution"))

        by_type = []
        _by_type = d.pop("by_type")
        for by_type_item_data in _by_type:
            by_type_item = ReviewTypeDto.from_dict(by_type_item_data)

            by_type.append(by_type_item)

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = ItemRatingDto.from_dict(items_item_data)

            items.append(items_item)

        reviews_summary_dto = cls(
            from_=from_,
            to=to,
            overall=overall,
            distribution=distribution,
            by_type=by_type,
            items=items,
        )

        reviews_summary_dto.additional_properties = d
        return reviews_summary_dto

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
