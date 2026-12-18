from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.downtime_summary_dto import DowntimeSummaryDto
    from ..models.error_scope_dto import ErrorScopeDto
    from ..models.error_type_dto import ErrorTypeDto
    from ..models.order_status_count_dto import OrderStatusCountDto


T = TypeVar("T", bound="OperationsSummaryDto")


@_attrs_define
class OperationsSummaryDto:
    """
    Attributes:
        currency (str):  Example: MXN.
        from_ (str):  Example: 2026-11-01.
        to (str):  Example: 2026-11-30.
        orders_with_errors (ErrorScopeDto):
        items_with_errors (ErrorScopeDto):
        lost_sales_pct_of_gross (float | None): Ventas perdidas por errores de pedido / ventas brutas x 100. `null` sin
            ventas. Example: 3.2.
        by_error_type (list[ErrorTypeDto]): Errores por tipo, de mayor a menor impacto (max. 20).
        downtime (DowntimeSummaryDto):
        order_status (list[OrderStatusCountDto]): Pedidos del Order History por estado.
    """

    currency: str
    from_: str
    to: str
    orders_with_errors: ErrorScopeDto
    items_with_errors: ErrorScopeDto
    lost_sales_pct_of_gross: float | None
    by_error_type: list[ErrorTypeDto]
    downtime: DowntimeSummaryDto
    order_status: list[OrderStatusCountDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        currency = self.currency

        from_ = self.from_

        to = self.to

        orders_with_errors = self.orders_with_errors.to_dict()

        items_with_errors = self.items_with_errors.to_dict()

        lost_sales_pct_of_gross: float | None
        lost_sales_pct_of_gross = self.lost_sales_pct_of_gross

        by_error_type = []
        for by_error_type_item_data in self.by_error_type:
            by_error_type_item = by_error_type_item_data.to_dict()
            by_error_type.append(by_error_type_item)

        downtime = self.downtime.to_dict()

        order_status = []
        for order_status_item_data in self.order_status:
            order_status_item = order_status_item_data.to_dict()
            order_status.append(order_status_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "currency": currency,
                "from": from_,
                "to": to,
                "orders_with_errors": orders_with_errors,
                "items_with_errors": items_with_errors,
                "lost_sales_pct_of_gross": lost_sales_pct_of_gross,
                "by_error_type": by_error_type,
                "downtime": downtime,
                "order_status": order_status,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.downtime_summary_dto import DowntimeSummaryDto
        from ..models.error_scope_dto import ErrorScopeDto
        from ..models.error_type_dto import ErrorTypeDto
        from ..models.order_status_count_dto import OrderStatusCountDto

        d = dict(src_dict)
        currency = d.pop("currency")

        from_ = d.pop("from")

        to = d.pop("to")

        orders_with_errors = ErrorScopeDto.from_dict(d.pop("orders_with_errors"))

        items_with_errors = ErrorScopeDto.from_dict(d.pop("items_with_errors"))

        def _parse_lost_sales_pct_of_gross(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        lost_sales_pct_of_gross = _parse_lost_sales_pct_of_gross(
            d.pop("lost_sales_pct_of_gross")
        )

        by_error_type = []
        _by_error_type = d.pop("by_error_type")
        for by_error_type_item_data in _by_error_type:
            by_error_type_item = ErrorTypeDto.from_dict(by_error_type_item_data)

            by_error_type.append(by_error_type_item)

        downtime = DowntimeSummaryDto.from_dict(d.pop("downtime"))

        order_status = []
        _order_status = d.pop("order_status")
        for order_status_item_data in _order_status:
            order_status_item = OrderStatusCountDto.from_dict(order_status_item_data)

            order_status.append(order_status_item)

        operations_summary_dto = cls(
            currency=currency,
            from_=from_,
            to=to,
            orders_with_errors=orders_with_errors,
            items_with_errors=items_with_errors,
            lost_sales_pct_of_gross=lost_sales_pct_of_gross,
            by_error_type=by_error_type,
            downtime=downtime,
            order_status=order_status,
        )

        operations_summary_dto.additional_properties = d
        return operations_summary_dto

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
