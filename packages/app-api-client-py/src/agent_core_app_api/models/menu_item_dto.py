from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="MenuItemDto")


@_attrs_define
class MenuItemDto:
    """
    Attributes:
        external_id (str): Id del producto en la plataforma. Example: ebd0f731-456f-4354-9f2c-65b142003148.
        name (str):  Example: Orden de 3 tacos de birria.
        description (None | str):  Example: Tres tacos de res en tortilla dorada.
        category_external_id (None | str):  Example: b9dd3f39-d13f-4215-b828-f45c4b6667a0.
        category_name (None | str):  Example: Tacos de birria.
        price (str): Precio decimal como texto. Example: 89.00.
        currency (str):  Example: MXN.
        available (bool | None): `null` = la plataforma no lo informa en la lectura de menu.
    """

    external_id: str
    name: str
    description: None | str
    category_external_id: None | str
    category_name: None | str
    price: str
    currency: str
    available: bool | None
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        external_id = self.external_id

        name = self.name

        description: None | str
        description = self.description

        category_external_id: None | str
        category_external_id = self.category_external_id

        category_name: None | str
        category_name = self.category_name

        price = self.price

        currency = self.currency

        available: bool | None
        available = self.available

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "external_id": external_id,
                "name": name,
                "description": description,
                "category_external_id": category_external_id,
                "category_name": category_name,
                "price": price,
                "currency": currency,
                "available": available,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        external_id = d.pop("external_id")

        name = d.pop("name")

        def _parse_description(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        description = _parse_description(d.pop("description"))

        def _parse_category_external_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        category_external_id = _parse_category_external_id(
            d.pop("category_external_id")
        )

        def _parse_category_name(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        category_name = _parse_category_name(d.pop("category_name"))

        price = d.pop("price")

        currency = d.pop("currency")

        def _parse_available(data: object) -> bool | None:
            if data is None:
                return data
            return cast(bool | None, data)

        available = _parse_available(d.pop("available"))

        menu_item_dto = cls(
            external_id=external_id,
            name=name,
            description=description,
            category_external_id=category_external_id,
            category_name=category_name,
            price=price,
            currency=currency,
            available=available,
        )

        menu_item_dto.additional_properties = d
        return menu_item_dto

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
