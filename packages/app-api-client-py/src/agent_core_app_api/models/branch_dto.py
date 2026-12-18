from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.branch_dto_hours import BranchDtoHours


T = TypeVar("T", bound="BranchDto")


@_attrs_define
class BranchDto:
    """
    Attributes:
        id (UUID):  Example: 9c4e1b7a-2d58-4e0f-a3c6-8b1d5f7e2a33.
        restaurant_id (UUID): Restaurante al que pertenece. Example: 5d0c7c0e-8f3a-4b1f-b0a1-2c9a7e4d1f22.
        name (str):  Example: Centro.
        address (None | str):  Example: Av. Juarez 100, CDMX.
        hours (BranchDtoHours): Horario semanal. Example: {'mon': [{'open': '09:00', 'close': '22:00'}]}.
    """

    id: UUID
    restaurant_id: UUID
    name: str
    address: None | str
    hours: BranchDtoHours
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        restaurant_id = str(self.restaurant_id)

        name = self.name

        address: None | str
        address = self.address

        hours = self.hours.to_dict()

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "restaurant_id": restaurant_id,
                "name": name,
                "address": address,
                "hours": hours,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.branch_dto_hours import BranchDtoHours

        d = dict(src_dict)
        id = UUID(d.pop("id"))

        restaurant_id = UUID(d.pop("restaurant_id"))

        name = d.pop("name")

        def _parse_address(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        address = _parse_address(d.pop("address"))

        hours = BranchDtoHours.from_dict(d.pop("hours"))

        branch_dto = cls(
            id=id,
            restaurant_id=restaurant_id,
            name=name,
            address=address,
            hours=hours,
        )

        branch_dto.additional_properties = d
        return branch_dto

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
