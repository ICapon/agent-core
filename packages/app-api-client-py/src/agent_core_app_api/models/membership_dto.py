from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.role import Role

T = TypeVar("T", bound="MembershipDto")


@_attrs_define
class MembershipDto:
    """
    Attributes:
        user_id (UUID): Id del usuario. Example: 7a1e9c34-52de-4f60-8a0b-3d8f2b6c4e55.
        tenant_id (UUID): Id del tenant. Example: 0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11.
        role (Role): Rol del usuario en el cliente.
    """

    user_id: UUID
    tenant_id: UUID
    role: Role
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        user_id = str(self.user_id)

        tenant_id = str(self.tenant_id)

        role = self.role.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "user_id": user_id,
                "tenant_id": tenant_id,
                "role": role,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        user_id = UUID(d.pop("user_id"))

        tenant_id = UUID(d.pop("tenant_id"))

        role = Role(d.pop("role"))

        membership_dto = cls(
            user_id=user_id,
            tenant_id=tenant_id,
            role=role,
        )

        membership_dto.additional_properties = d
        return membership_dto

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
