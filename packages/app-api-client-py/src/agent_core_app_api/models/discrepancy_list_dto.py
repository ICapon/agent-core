from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.discrepancy_dto import DiscrepancyDto


T = TypeVar("T", bound="DiscrepancyListDto")


@_attrs_define
class DiscrepancyListDto:
    """
    Attributes:
        open_count (float): Discrepancias abiertas del restaurante (sin importar el filtro de estado). Example: 1.
        items (list[DiscrepancyDto]): Hasta 200, de la mas reciente a la mas antigua.
    """

    open_count: float
    items: list[DiscrepancyDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        open_count = self.open_count

        items = []
        for items_item_data in self.items:
            items_item = items_item_data.to_dict()
            items.append(items_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "open_count": open_count,
                "items": items,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.discrepancy_dto import DiscrepancyDto

        d = dict(src_dict)
        open_count = d.pop("open_count")

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = DiscrepancyDto.from_dict(items_item_data)

            items.append(items_item)

        discrepancy_list_dto = cls(
            open_count=open_count,
            items=items,
        )

        discrepancy_list_dto.additional_properties = d
        return discrepancy_list_dto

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
