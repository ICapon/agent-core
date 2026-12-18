from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.menu_change_input_field import MenuChangeInputField
from ..types import UNSET, Unset

T = TypeVar("T", bound="MenuChangeInput")


@_attrs_define
class MenuChangeInput:
    """
    Attributes:
        branch_id (UUID): Sucursal del restaurante. Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
        external_id (str): Id del producto en la plataforma (`external_id` del menu). Example:
            ebd0f731-456f-4354-9f2c-65b142003148.
        field (MenuChangeInputField):  Example: price.
        price (str | Unset): Nuevo precio decimal (obligatorio con `field=price`). Example: 97.90.
        expected_price (str | Unset): Precio que se esperaba (el de la propuesta). Si la plataforma ya cambio, el
            resultado es `stale` y no se toca. Example: 89.00.
        available (bool | Unset): Con `field=availability`: `false` pausa, `true` reanuda. Example: False.
        suspend_hours (float | Unset): Horas de pausa (1-168, por defecto 24). Solo con `available=false`. Example: 24.
    """

    branch_id: UUID
    external_id: str
    field: MenuChangeInputField
    price: str | Unset = UNSET
    expected_price: str | Unset = UNSET
    available: bool | Unset = UNSET
    suspend_hours: float | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        external_id = self.external_id

        field = self.field.value

        price = self.price

        expected_price = self.expected_price

        available = self.available

        suspend_hours = self.suspend_hours

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "external_id": external_id,
                "field": field,
            }
        )
        if price is not UNSET:
            field_dict["price"] = price
        if expected_price is not UNSET:
            field_dict["expected_price"] = expected_price
        if available is not UNSET:
            field_dict["available"] = available
        if suspend_hours is not UNSET:
            field_dict["suspend_hours"] = suspend_hours

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        external_id = d.pop("external_id")

        field = MenuChangeInputField(d.pop("field"))

        price = d.pop("price", UNSET)

        expected_price = d.pop("expected_price", UNSET)

        available = d.pop("available", UNSET)

        suspend_hours = d.pop("suspend_hours", UNSET)

        menu_change_input = cls(
            branch_id=branch_id,
            external_id=external_id,
            field=field,
            price=price,
            expected_price=expected_price,
            available=available,
            suspend_hours=suspend_hours,
        )

        menu_change_input.additional_properties = d
        return menu_change_input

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
