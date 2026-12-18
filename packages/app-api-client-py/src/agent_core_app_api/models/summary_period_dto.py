from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.group_total_dto import GroupTotalDto


T = TypeVar("T", bound="SummaryPeriodDto")


@_attrs_define
class SummaryPeriodDto:
    """
    Attributes:
        period_start (str):  Example: 2026-11-30.
        period_end (str):  Example: 2026-12-06.
        income (str): Ingresos pagados (venta). Example: 12500.00.
        expense (str): Egresos pagados. Example: 9100.00.
        pending_expense (str): Egresos pendientes de pago (se reportan aparte). Example: 1500.00.
        profit (str): Utilidad = ingresos - egresos pagados. Example: 3400.00.
        profit_after_pending (str): Utilidad descontando los pendientes. Example: 1900.00.
        expense_by_group (list[GroupTotalDto]): Egresos pagados por grupo, con % sobre la venta.
    """

    period_start: str
    period_end: str
    income: str
    expense: str
    pending_expense: str
    profit: str
    profit_after_pending: str
    expense_by_group: list[GroupTotalDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        period_start = self.period_start

        period_end = self.period_end

        income = self.income

        expense = self.expense

        pending_expense = self.pending_expense

        profit = self.profit

        profit_after_pending = self.profit_after_pending

        expense_by_group = []
        for expense_by_group_item_data in self.expense_by_group:
            expense_by_group_item = expense_by_group_item_data.to_dict()
            expense_by_group.append(expense_by_group_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "period_start": period_start,
                "period_end": period_end,
                "income": income,
                "expense": expense,
                "pending_expense": pending_expense,
                "profit": profit,
                "profit_after_pending": profit_after_pending,
                "expense_by_group": expense_by_group,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.group_total_dto import GroupTotalDto

        d = dict(src_dict)
        period_start = d.pop("period_start")

        period_end = d.pop("period_end")

        income = d.pop("income")

        expense = d.pop("expense")

        pending_expense = d.pop("pending_expense")

        profit = d.pop("profit")

        profit_after_pending = d.pop("profit_after_pending")

        expense_by_group = []
        _expense_by_group = d.pop("expense_by_group")
        for expense_by_group_item_data in _expense_by_group:
            expense_by_group_item = GroupTotalDto.from_dict(expense_by_group_item_data)

            expense_by_group.append(expense_by_group_item)

        summary_period_dto = cls(
            period_start=period_start,
            period_end=period_end,
            income=income,
            expense=expense,
            pending_expense=pending_expense,
            profit=profit,
            profit_after_pending=profit_after_pending,
            expense_by_group=expense_by_group,
        )

        summary_period_dto.additional_properties = d
        return summary_period_dto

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
