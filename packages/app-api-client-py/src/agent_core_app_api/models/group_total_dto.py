from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="GroupTotalDto")


@_attrs_define
class GroupTotalDto:
    """
    Attributes:
        summary_group (str): Grupo de resumen de la categoria. Example: cost_of_sales.
        total (str):  Example: 5200.00.
        pct_of_sales (None | str): % sobre la venta del periodo; null si no hubo venta. Example: 41.60.
    """

    summary_group: str
    total: str
    pct_of_sales: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        summary_group = self.summary_group

        total = self.total

        pct_of_sales: None | str
        pct_of_sales = self.pct_of_sales

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "summary_group": summary_group,
                "total": total,
                "pct_of_sales": pct_of_sales,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        summary_group = d.pop("summary_group")

        total = d.pop("total")

        def _parse_pct_of_sales(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        pct_of_sales = _parse_pct_of_sales(d.pop("pct_of_sales"))

        group_total_dto = cls(
            summary_group=summary_group,
            total=total,
            pct_of_sales=pct_of_sales,
        )

        group_total_dto.additional_properties = d
        return group_total_dto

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
