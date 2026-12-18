from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="ErrorScopeDto")


@_attrs_define
class ErrorScopeDto:
    """
    Attributes:
        orders (float): Pedidos distintos con error. Example: 12.
        lost_sales_minor (float): Ventas perdidas (importe afectado). Importe en unidades menores (centavos) como
            entero. Example: 150000.
    """

    orders: float
    lost_sales_minor: float
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        orders = self.orders

        lost_sales_minor = self.lost_sales_minor

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "orders": orders,
                "lost_sales_minor": lost_sales_minor,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        orders = d.pop("orders")

        lost_sales_minor = d.pop("lost_sales_minor")

        error_scope_dto = cls(
            orders=orders,
            lost_sales_minor=lost_sales_minor,
        )

        error_scope_dto.additional_properties = d
        return error_scope_dto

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
