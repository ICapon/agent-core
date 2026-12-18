from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="DowntimeSummaryDto")


@_attrs_define
class DowntimeSummaryDto:
    """
    Attributes:
        incidents (float): Incidentes de tienda offline. Example: 3.
        total_minutes (float):  Example: 215.
        estimated_lost_sales_minor (float): ESTIMACION de ventas perdidas por downtime: horas offline x venta bruta
            media por hora (supone 12 h abiertas al dia). Importe en unidades menores (centavos) como entero. Example:
            45000.
    """

    incidents: float
    total_minutes: float
    estimated_lost_sales_minor: float
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        incidents = self.incidents

        total_minutes = self.total_minutes

        estimated_lost_sales_minor = self.estimated_lost_sales_minor

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "incidents": incidents,
                "total_minutes": total_minutes,
                "estimated_lost_sales_minor": estimated_lost_sales_minor,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        incidents = d.pop("incidents")

        total_minutes = d.pop("total_minutes")

        estimated_lost_sales_minor = d.pop("estimated_lost_sales_minor")

        downtime_summary_dto = cls(
            incidents=incidents,
            total_minutes=total_minutes,
            estimated_lost_sales_minor=estimated_lost_sales_minor,
        )

        downtime_summary_dto.additional_properties = d
        return downtime_summary_dto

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
