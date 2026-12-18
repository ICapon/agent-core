from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.entry_dto import EntryDto
    from ..models.payable_group_dto import PayableGroupDto


T = TypeVar("T", bound="PayablesDto")


@_attrs_define
class PayablesDto:
    """
    Attributes:
        total (str): Total por pagar. Example: 4700.00.
        count (float):  Example: 3.
        groups (list[PayableGroupDto]): Por proveedor, del mayor al menor.
        items (list[EntryDto]): Pendientes del mas antiguo al mas reciente (maximo 200).
    """

    total: str
    count: float
    groups: list[PayableGroupDto]
    items: list[EntryDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        total = self.total

        count = self.count

        groups = []
        for groups_item_data in self.groups:
            groups_item = groups_item_data.to_dict()
            groups.append(groups_item)

        items = []
        for items_item_data in self.items:
            items_item = items_item_data.to_dict()
            items.append(items_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "total": total,
                "count": count,
                "groups": groups,
                "items": items,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.entry_dto import EntryDto
        from ..models.payable_group_dto import PayableGroupDto

        d = dict(src_dict)
        total = d.pop("total")

        count = d.pop("count")

        groups = []
        _groups = d.pop("groups")
        for groups_item_data in _groups:
            groups_item = PayableGroupDto.from_dict(groups_item_data)

            groups.append(groups_item)

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = EntryDto.from_dict(items_item_data)

            items.append(items_item)

        payables_dto = cls(
            total=total,
            count=count,
            groups=groups,
            items=items,
        )

        payables_dto.additional_properties = d
        return payables_dto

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
