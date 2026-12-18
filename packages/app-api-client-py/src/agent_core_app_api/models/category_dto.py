from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.category_dto_type import CategoryDtoType

T = TypeVar("T", bound="CategoryDto")


@_attrs_define
class CategoryDto:
    """
    Attributes:
        id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        name (str):  Example: Compras de insumos.
        type_ (CategoryDtoType):
        summary_group (str): Grupo del reporte de resumen. Example: cost_of_sales.
        parent_id (None | UUID):
        sort_order (float):  Example: 2.
        is_active (bool):  Example: True.
    """

    id: UUID
    name: str
    type_: CategoryDtoType
    summary_group: str
    parent_id: None | UUID
    sort_order: float
    is_active: bool
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        name = self.name

        type_ = self.type_.value

        summary_group = self.summary_group

        parent_id: None | str
        if isinstance(self.parent_id, UUID):
            parent_id = str(self.parent_id)
        else:
            parent_id = self.parent_id

        sort_order = self.sort_order

        is_active = self.is_active

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "name": name,
                "type": type_,
                "summary_group": summary_group,
                "parent_id": parent_id,
                "sort_order": sort_order,
                "is_active": is_active,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        name = d.pop("name")

        type_ = CategoryDtoType(d.pop("type"))

        summary_group = d.pop("summary_group")

        def _parse_parent_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                parent_id_type_0 = UUID(data)

                return parent_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        parent_id = _parse_parent_id(d.pop("parent_id"))

        sort_order = d.pop("sort_order")

        is_active = d.pop("is_active")

        category_dto = cls(
            id=id,
            name=name,
            type_=type_,
            summary_group=summary_group,
            parent_id=parent_id,
            sort_order=sort_order,
            is_active=is_active,
        )

        category_dto.additional_properties = d
        return category_dto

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
