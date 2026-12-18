from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.create_counterparty_dto_type import CreateCounterpartyDtoType
from ..types import UNSET, Unset

T = TypeVar("T", bound="CreateCounterpartyDto")


@_attrs_define
class CreateCounterpartyDto:
    """
    Attributes:
        name (str):  Example: Su Karne.
        aliases (list[str] | Unset):  Example: ['su karne'].
        type_ (CreateCounterpartyDtoType | Unset):  Default: CreateCounterpartyDtoType.SUPPLIER.
    """

    name: str
    aliases: list[str] | Unset = UNSET
    type_: CreateCounterpartyDtoType | Unset = CreateCounterpartyDtoType.SUPPLIER
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        name = self.name

        aliases: list[str] | Unset = UNSET
        if not isinstance(self.aliases, Unset):
            aliases = self.aliases

        type_: str | Unset = UNSET
        if not isinstance(self.type_, Unset):
            type_ = self.type_.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "name": name,
            }
        )
        if aliases is not UNSET:
            field_dict["aliases"] = aliases
        if type_ is not UNSET:
            field_dict["type"] = type_

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        name = d.pop("name")

        aliases = cast(list[str], d.pop("aliases", UNSET))

        _type_ = d.pop("type", UNSET)
        type_: CreateCounterpartyDtoType | Unset
        if isinstance(_type_, Unset):
            type_ = UNSET
        else:
            type_ = CreateCounterpartyDtoType(_type_)

        create_counterparty_dto = cls(
            name=name,
            aliases=aliases,
            type_=type_,
        )

        create_counterparty_dto.additional_properties = d
        return create_counterparty_dto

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
