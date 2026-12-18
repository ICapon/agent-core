from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.summary_dto_group_by import SummaryDtoGroupBy

if TYPE_CHECKING:
    from ..models.summary_period_dto import SummaryPeriodDto


T = TypeVar("T", bound="SummaryDto")


@_attrs_define
class SummaryDto:
    """
    Attributes:
        from_ (str):  Example: 2026-12-01.
        to (str):  Example: 2026-12-31.
        group_by (SummaryDtoGroupBy):
        periods (list[SummaryPeriodDto]): Periodos de mas antiguo a mas reciente. Las semanas en los bordes se recortan
            al rango.
        totals (SummaryPeriodDto):
    """

    from_: str
    to: str
    group_by: SummaryDtoGroupBy
    periods: list[SummaryPeriodDto]
    totals: SummaryPeriodDto
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        from_ = self.from_

        to = self.to

        group_by = self.group_by.value

        periods = []
        for periods_item_data in self.periods:
            periods_item = periods_item_data.to_dict()
            periods.append(periods_item)

        totals = self.totals.to_dict()

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "from": from_,
                "to": to,
                "group_by": group_by,
                "periods": periods,
                "totals": totals,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.summary_period_dto import SummaryPeriodDto

        d = dict(src_dict)
        from_ = d.pop("from")

        to = d.pop("to")

        group_by = SummaryDtoGroupBy(d.pop("group_by"))

        periods = []
        _periods = d.pop("periods")
        for periods_item_data in _periods:
            periods_item = SummaryPeriodDto.from_dict(periods_item_data)

            periods.append(periods_item)

        totals = SummaryPeriodDto.from_dict(d.pop("totals"))

        summary_dto = cls(
            from_=from_,
            to=to,
            group_by=group_by,
            periods=periods,
            totals=totals,
        )

        summary_dto.additional_properties = d
        return summary_dto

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
