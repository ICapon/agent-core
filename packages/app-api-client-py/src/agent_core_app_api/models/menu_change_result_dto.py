from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.menu_change_result_dto_field import MenuChangeResultDtoField
from ..models.menu_change_result_dto_status import MenuChangeResultDtoStatus

T = TypeVar("T", bound="MenuChangeResultDto")


@_attrs_define
class MenuChangeResultDto:
    """
    Attributes:
        branch_id (UUID):  Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
        external_id (str):  Example: ebd0f731-456f-4354-9f2c-65b142003148.
        field (MenuChangeResultDtoField):  Example: price.
        status (MenuChangeResultDtoStatus): `applied` (verificado releyendo la plataforma), `stale` (el precio ya no era
            el esperado: no se toco), `not_found`, `unsupported` (sin conexion/capacidad) o `failed`. Example: applied.
        detail (None | str): Detalle saneado (nunca tokens ni cuerpo de Uber).
    """

    branch_id: UUID
    external_id: str
    field: MenuChangeResultDtoField
    status: MenuChangeResultDtoStatus
    detail: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        external_id = self.external_id

        field = self.field.value

        status = self.status.value

        detail: None | str
        detail = self.detail

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "external_id": external_id,
                "field": field,
                "status": status,
                "detail": detail,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        external_id = d.pop("external_id")

        field = MenuChangeResultDtoField(d.pop("field"))

        status = MenuChangeResultDtoStatus(d.pop("status"))

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))

        menu_change_result_dto = cls(
            branch_id=branch_id,
            external_id=external_id,
            field=field,
            status=status,
            detail=detail,
        )

        menu_change_result_dto.additional_properties = d
        return menu_change_result_dto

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
