from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.branch_menu_entry_dto_platform import BranchMenuEntryDtoPlatform

if TYPE_CHECKING:
    from ..models.menu_category_dto import MenuCategoryDto
    from ..models.menu_item_dto import MenuItemDto


T = TypeVar("T", bound="BranchMenuEntryDto")


@_attrs_define
class BranchMenuEntryDto:
    """
    Attributes:
        platform (BranchMenuEntryDtoPlatform):  Example: uber_eats.
        version (float): Numero de la version vigente. Example: 3.
        synced_at (datetime.datetime): Ultima lectura contra la plataforma. Example: 2026-11-27T20:00:00.000Z.
        categories (list[MenuCategoryDto]):
        items (list[MenuItemDto]):
        branch_id (UUID): Id de la sucursal. Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
    """

    platform: BranchMenuEntryDtoPlatform
    version: float
    synced_at: datetime.datetime
    categories: list[MenuCategoryDto]
    items: list[MenuItemDto]
    branch_id: UUID
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        platform = self.platform.value

        version = self.version

        synced_at = self.synced_at.isoformat()

        categories = []
        for categories_item_data in self.categories:
            categories_item = categories_item_data.to_dict()
            categories.append(categories_item)

        items = []
        for items_item_data in self.items:
            items_item = items_item_data.to_dict()
            items.append(items_item)

        branch_id = str(self.branch_id)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "platform": platform,
                "version": version,
                "synced_at": synced_at,
                "categories": categories,
                "items": items,
                "branch_id": branch_id,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.menu_category_dto import MenuCategoryDto
        from ..models.menu_item_dto import MenuItemDto

        d = dict(src_dict)
        platform = BranchMenuEntryDtoPlatform(d.pop("platform"))

        version = d.pop("version")

        synced_at = datetime.datetime.fromisoformat(d.pop("synced_at"))

        categories = []
        _categories = d.pop("categories")
        for categories_item_data in _categories:
            categories_item = MenuCategoryDto.from_dict(categories_item_data)

            categories.append(categories_item)

        items = []
        _items = d.pop("items")
        for items_item_data in _items:
            items_item = MenuItemDto.from_dict(items_item_data)

            items.append(items_item)

        branch_id = UUID(d.pop("branch_id"))

        branch_menu_entry_dto = cls(
            platform=platform,
            version=version,
            synced_at=synced_at,
            categories=categories,
            items=items,
            branch_id=branch_id,
        )

        branch_menu_entry_dto.additional_properties = d
        return branch_menu_entry_dto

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
