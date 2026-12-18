from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.payout_dto import PayoutDto


T = TypeVar("T", bound="PayoutListDto")


@_attrs_define
class PayoutListDto:
    """
    Attributes:
        from_ (str):  Example: 2026-11-01.
        to (str):  Example: 2026-11-30.
        total_net_payout_minor (float): Suma del payout neto de la lista. Importe en unidades menores (centavos) como
            entero. Example: 113537.
        items (list[PayoutDto]): Hasta 200 payouts, del mas reciente al mas antiguo.
    """

    from_: str
    to: str
    total_net_payout_minor: float
    items: list[PayoutDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        from_ = self.from_

        to = self.to

        total_net_payout_minor = self.total_net_payout_minor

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
                "total_net_payout_minor": total_net_payout_minor,
                "items": items,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.payout_dto import PayoutDto

        d = dict(src_dict)
        from_ = d.pop("from")

        to = d.pop("to")

        total_net_payout_minor = d.pop("total_net_payout_minor")

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = PayoutDto.from_dict(items_item_data)

            items.append(items_item)

        payout_list_dto = cls(
            from_=from_,
            to=to,
            total_net_payout_minor=total_net_payout_minor,
            items=items,
        )

        payout_list_dto.additional_properties = d
        return payout_list_dto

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
