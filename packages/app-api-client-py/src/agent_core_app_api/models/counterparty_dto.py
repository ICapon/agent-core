from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.counterparty_dto_type import CounterpartyDtoType

T = TypeVar("T", bound="CounterpartyDto")


@_attrs_define
class CounterpartyDto:
    """
    Attributes:
        id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        name (str):  Example: Su Karne.
        aliases (list[str]): Variantes en minusculas que el agente resuelve a esta contraparte. Example: ['su karne',
            'carniceria'].
        type_ (CounterpartyDtoType):
        is_active (bool):  Example: True.
    """

    id: UUID
    name: str
    aliases: list[str]
    type_: CounterpartyDtoType
    is_active: bool
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        name = self.name

        aliases = self.aliases

        type_ = self.type_.value

        is_active = self.is_active

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "name": name,
                "aliases": aliases,
                "type": type_,
                "is_active": is_active,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        name = d.pop("name")

        aliases = cast(list[str], d.pop("aliases"))

        type_ = CounterpartyDtoType(d.pop("type"))

        is_active = d.pop("is_active")

        counterparty_dto = cls(
            id=id,
            name=name,
            aliases=aliases,
            type_=type_,
            is_active=is_active,
        )

        counterparty_dto.additional_properties = d
        return counterparty_dto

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
