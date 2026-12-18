from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.org_type import OrgType
from ..models.role import Role

T = TypeVar("T", bound="UserOrganizationDto")


@_attrs_define
class UserOrganizationDto:
    """
    Attributes:
        id (UUID): Id del cliente (tenant). Example: 0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11.
        name (str):  Example: Taqueria El Sol.
        type_ (OrgType): Tipo de tenant.
        role (Role): Rol del usuario en el cliente.
        restaurant_count (float): Restaurantes activos (no archivados). Example: 2.
        branch_count (float): Sucursales de los restaurantes activos. Example: 5.
        archived_at (datetime.datetime | None):
        created_at (datetime.datetime):  Example: 2026-01-15T10:30:00.000Z.
    """

    id: UUID
    name: str
    type_: OrgType
    role: Role
    restaurant_count: float
    branch_count: float
    archived_at: datetime.datetime | None
    created_at: datetime.datetime
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        name = self.name

        type_ = self.type_.value

        role = self.role.value

        restaurant_count = self.restaurant_count

        branch_count = self.branch_count

        archived_at: None | str
        if isinstance(self.archived_at, datetime.datetime):
            archived_at = self.archived_at.isoformat()
        else:
            archived_at = self.archived_at

        created_at = self.created_at.isoformat()

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "name": name,
                "type": type_,
                "role": role,
                "restaurant_count": restaurant_count,
                "branch_count": branch_count,
                "archived_at": archived_at,
                "created_at": created_at,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        name = d.pop("name")

        type_ = OrgType(d.pop("type"))

        role = Role(d.pop("role"))

        restaurant_count = d.pop("restaurant_count")

        branch_count = d.pop("branch_count")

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

        user_organization_dto = cls(
            id=id,
            name=name,
            type_=type_,
            role=role,
            restaurant_count=restaurant_count,
            branch_count=branch_count,
            archived_at=archived_at,
            created_at=created_at,
        )

        user_organization_dto.additional_properties = d
        return user_organization_dto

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
