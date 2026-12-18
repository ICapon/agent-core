from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.top_item_dto import TopItemDto


T = TypeVar("T", bound="TopItemListDto")


@_attrs_define
class TopItemListDto:
    """
    Attributes:
        currency (str):  Example: MXN.
        from_ (str):  Example: 2026-11-01.
        to (str):  Example: 2026-11-30.
        items (list[TopItemDto]): Ordenados por ventas brutas descendente.
    """

    currency: str
    from_: str
    to: str
    items: list[TopItemDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        currency = self.currency

        from_ = self.from_

        to = self.to

        items = []
        for items_item_data in self.items:
            items_item = items_item_data.to_dict()
            items.append(items_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "currency": currency,
                "from": from_,
                "to": to,
                "items": items,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.top_item_dto import TopItemDto

        d = dict(src_dict)
        currency = d.pop("currency")

        from_ = d.pop("from")

        to = d.pop("to")

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = TopItemDto.from_dict(items_item_data)

            items.append(items_item)

        top_item_list_dto = cls(
            currency=currency,
            from_=from_,
            to=to,
            items=items,
        )

        top_item_list_dto.additional_properties = d
        return top_item_list_dto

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
