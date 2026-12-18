from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.hours_change_result_dto_kind import HoursChangeResultDtoKind
from ..models.hours_change_result_dto_status import HoursChangeResultDtoStatus

T = TypeVar("T", bound="HoursChangeResultDto")


@_attrs_define
class HoursChangeResultDto:
    """
    Attributes:
        branch_id (UUID):  Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
        kind (HoursChangeResultDtoKind):  Example: holiday_hours.
        status (HoursChangeResultDtoStatus): `applied` (verificado releyendo los horarios de la plataforma), `not_found`
            (sucursal), `unsupported` (sin conexion a Uber Eats) o `failed`. Example: applied.
        detail (None | str): Detalle saneado (nunca tokens ni cuerpo de Uber).
    """

    branch_id: UUID
    kind: HoursChangeResultDtoKind
    status: HoursChangeResultDtoStatus
    detail: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        kind = self.kind.value

        status = self.status.value

        detail: None | str
        detail = self.detail

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "kind": kind,
                "status": status,
                "detail": detail,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        kind = HoursChangeResultDtoKind(d.pop("kind"))

        status = HoursChangeResultDtoStatus(d.pop("status"))

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))

        hours_change_result_dto = cls(
            branch_id=branch_id,
            kind=kind,
            status=status,
            detail=detail,
        )

        hours_change_result_dto.additional_properties = d
        return hours_change_result_dto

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
