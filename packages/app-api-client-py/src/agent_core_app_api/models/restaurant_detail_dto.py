from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.branch_dto import BranchDto


T = TypeVar("T", bound="RestaurantDetailDto")


@_attrs_define
class RestaurantDetailDto:
    """
    Attributes:
        id (UUID): Id del restaurante. Example: 5d0c7c0e-8f3a-4b1f-b0a1-2c9a7e4d1f22.
        tenant_id (UUID): Tenant propietario. Example: 0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11.
        name (str): Nombre de la marca. Example: Taqueria El Sol.
        currency (str): Moneda ISO 4217. Example: MXN.
        timezone (str): Zona horaria IANA. Example: America/Mexico_City.
        archived_at (datetime.datetime | None): Fecha de archivado; null si esta activo.
        created_at (datetime.datetime):  Example: 2026-01-15T10:30:00.000Z.
        branches (list[BranchDto]): Sucursales ordenadas por fecha de alta.
    """

    id: UUID
    tenant_id: UUID
    name: str
    currency: str
    timezone: str
    archived_at: datetime.datetime | None
    created_at: datetime.datetime
    branches: list[BranchDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        tenant_id = str(self.tenant_id)

        name = self.name

        currency = self.currency

        timezone = self.timezone

        archived_at: None | str
        if isinstance(self.archived_at, datetime.datetime):
            archived_at = self.archived_at.isoformat()
        else:
            archived_at = self.archived_at

        created_at = self.created_at.isoformat()

        branches = []
        for branches_item_data in self.branches:
            branches_item = branches_item_data.to_dict()
            branches.append(branches_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "tenant_id": tenant_id,
                "name": name,
                "currency": currency,
                "timezone": timezone,
                "archived_at": archived_at,
                "created_at": created_at,
                "branches": branches,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.branch_dto import BranchDto

        d = dict(src_dict)
        id = UUID(d.pop("id"))

        tenant_id = UUID(d.pop("tenant_id"))

        name = d.pop("name")

        currency = d.pop("currency")

        timezone = d.pop("timezone")

        def _parse_archived_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                archived_at_type_0 = datetime.datetime.fromisoformat(data)

                return archived_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        archived_at = _parse_archived_at(d.pop("archived_at"))

        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))

        branches = []
        _branches = d.pop("branches")
        for branches_item_data in _branches:
            branches_item = BranchDto.from_dict(branches_item_data)

            branches.append(branches_item)

        restaurant_detail_dto = cls(
            id=id,
            tenant_id=tenant_id,
            name=name,
            currency=currency,
            timezone=timezone,
            archived_at=archived_at,
            created_at=created_at,
            branches=branches,
        )

        restaurant_detail_dto.additional_properties = d
        return restaurant_detail_dto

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
