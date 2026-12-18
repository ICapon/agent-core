from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.top_item_dto_data_status import TopItemDtoDataStatus

T = TypeVar("T", bound="TopItemDto")


@_attrs_define
class TopItemDto:
    """
    Attributes:
        item_key (str): Id del producto en Uber, o su nombre si el CSV no trae id. Example: it-1.
        name (str):  Example: Tacos de birria, orden de 3.
        quantity (float): Unidades vendidas. Example: 120.
        gross_minor (float): Ventas brutas del item. Importe en unidades menores (centavos) como entero. Example: 10680.
        discount_minor (float): Descuentos del item. Importe en unidades menores (centavos) como entero. Example: 500.
        orders (float): Pedidos distintos que lo incluyen. Example: 55.
        data_status (TopItemDtoDataStatus):  Example: settled.
    """

    item_key: str
    name: str
    quantity: float
    gross_minor: float
    discount_minor: float
    orders: float
    data_status: TopItemDtoDataStatus
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        item_key = self.item_key

        name = self.name

        quantity = self.quantity

        gross_minor = self.gross_minor

        discount_minor = self.discount_minor

        orders = self.orders

        data_status = self.data_status.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "item_key": item_key,
                "name": name,
                "quantity": quantity,
                "gross_minor": gross_minor,
                "discount_minor": discount_minor,
                "orders": orders,
                "data_status": data_status,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        item_key = d.pop("item_key")

        name = d.pop("name")

        quantity = d.pop("quantity")

        gross_minor = d.pop("gross_minor")

        discount_minor = d.pop("discount_minor")

        orders = d.pop("orders")

        data_status = TopItemDtoDataStatus(d.pop("data_status"))

        top_item_dto = cls(
            item_key=item_key,
            name=name,
            quantity=quantity,
            gross_minor=gross_minor,
            discount_minor=discount_minor,
            orders=orders,
            data_status=data_status,
        )

        top_item_dto.additional_properties = d
        return top_item_dto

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
