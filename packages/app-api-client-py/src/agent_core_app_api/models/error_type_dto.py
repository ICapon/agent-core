from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.error_type_dto_scope import ErrorTypeDtoScope

T = TypeVar("T", bound="ErrorTypeDto")


@_attrs_define
class ErrorTypeDto:
    """
    Attributes:
        scope (ErrorTypeDtoScope):  Example: order.
        error_type (str):  Example: Item unavailable.
        orders (float):  Example: 7.
        lost_sales_minor (float): Importe en unidades menores (centavos) como entero. Example: 80000.
    """

    scope: ErrorTypeDtoScope
    error_type: str
    orders: float
    lost_sales_minor: float
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        scope = self.scope.value

        error_type = self.error_type

        orders = self.orders

        lost_sales_minor = self.lost_sales_minor

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "scope": scope,
                "error_type": error_type,
                "orders": orders,
                "lost_sales_minor": lost_sales_minor,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        scope = ErrorTypeDtoScope(d.pop("scope"))

        error_type = d.pop("error_type")

        orders = d.pop("orders")

        lost_sales_minor = d.pop("lost_sales_minor")

        error_type_dto = cls(
            scope=scope,
            error_type=error_type,
            orders=orders,
            lost_sales_minor=lost_sales_minor,
        )

        error_type_dto.additional_properties = d
        return error_type_dto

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
