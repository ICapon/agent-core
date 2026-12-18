from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="MenuCategoryDto")


@_attrs_define
class MenuCategoryDto:
    """
    Attributes:
        external_id (str): Id de la categoria en la plataforma. Example: f9011771-a11f-41e5-a683-fede5d8eed5e.
        name (str):  Example: Bebidas.
        position (float): Posicion en el menu de la plataforma. Example: 0.
    """

    external_id: str
    name: str
    position: float
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        external_id = self.external_id

        name = self.name

        position = self.position

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "external_id": external_id,
                "name": name,
                "position": position,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        external_id = d.pop("external_id")

        name = d.pop("name")

        position = d.pop("position")

        menu_category_dto = cls(
            external_id=external_id,
            name=name,
            position=position,
        )

        menu_category_dto.additional_properties = d
        return menu_category_dto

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
