from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.sales_bucket_dto_data_status import SalesBucketDtoDataStatus

T = TypeVar("T", bound="SalesBucketDto")


@_attrs_define
class SalesBucketDto:
    """
    Attributes:
        orders (float): Pedidos con datos financieros en el periodo. Example: 42.
        settled_orders (float): Pedidos cuyo dato ya esta asentado (reporte de Uber con mas de 72 h). Example: 40.
        provisional_orders (float): Pedidos aun provisionales (webhook o reporte reciente, pueden cambiar). Example: 2.
        gross_sales_minor (float): Ventas brutas. Importe en unidades menores (centavos) como entero. Example: 1250000.
        discounts_minor (float): Promociones/descuentos. Importe en unidades menores (centavos) como entero. Example:
            80000.
        uber_fee_minor (float): Comision de Uber. Importe en unidades menores (centavos) como entero. Example: 312500.
        commission_pct (float | None): Comision efectiva: comision / ventas brutas x 100 (2 decimales). `null` sin
            ventas. Example: 25.
        taxes_minor (float): Impuestos. Importe en unidades menores (centavos) como entero. Example: 200000.
        tips_minor (float): Propinas. Importe en unidades menores (centavos) como entero. Example: 30000.
        refunds_minor (float): Reembolsos. Importe en unidades menores (centavos) como entero. Example: 12000.
        net_payout_minor (float): Suma del payout neto reportado. Importe en unidades menores (centavos) como entero.
            Example: 940000.
        avg_ticket_minor (float | None): Ticket promedio (ventas brutas / pedidos). Importe en unidades menores
            (centavos) como entero. `null` sin pedidos. Example: 29761.
        data_status (SalesBucketDtoDataStatus): `settled` todo asentado, `provisional` nada asentado, `mixed` ambos,
            `empty` sin pedidos. Example: mixed.
        period_start (str): Inicio del periodo (`YYYY-MM-DD`; lunes si es semana, dia 1 si es mes). Example: 2026-11-23.
    """

    orders: float
    settled_orders: float
    provisional_orders: float
    gross_sales_minor: float
    discounts_minor: float
    uber_fee_minor: float
    commission_pct: float | None
    taxes_minor: float
    tips_minor: float
    refunds_minor: float
    net_payout_minor: float
    avg_ticket_minor: float | None
    data_status: SalesBucketDtoDataStatus
    period_start: str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        orders = self.orders

        settled_orders = self.settled_orders

        provisional_orders = self.provisional_orders

        gross_sales_minor = self.gross_sales_minor

        discounts_minor = self.discounts_minor

        uber_fee_minor = self.uber_fee_minor

        commission_pct: float | None
        commission_pct = self.commission_pct

        taxes_minor = self.taxes_minor

        tips_minor = self.tips_minor

        refunds_minor = self.refunds_minor

        net_payout_minor = self.net_payout_minor

        avg_ticket_minor: float | None
        avg_ticket_minor = self.avg_ticket_minor

        data_status = self.data_status.value

        period_start = self.period_start

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "orders": orders,
                "settled_orders": settled_orders,
                "provisional_orders": provisional_orders,
                "gross_sales_minor": gross_sales_minor,
                "discounts_minor": discounts_minor,
                "uber_fee_minor": uber_fee_minor,
                "commission_pct": commission_pct,
                "taxes_minor": taxes_minor,
                "tips_minor": tips_minor,
                "refunds_minor": refunds_minor,
                "net_payout_minor": net_payout_minor,
                "avg_ticket_minor": avg_ticket_minor,
                "data_status": data_status,
                "period_start": period_start,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        orders = d.pop("orders")

        settled_orders = d.pop("settled_orders")

        provisional_orders = d.pop("provisional_orders")

        gross_sales_minor = d.pop("gross_sales_minor")

        discounts_minor = d.pop("discounts_minor")

        uber_fee_minor = d.pop("uber_fee_minor")

        def _parse_commission_pct(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        commission_pct = _parse_commission_pct(d.pop("commission_pct"))

        taxes_minor = d.pop("taxes_minor")

        tips_minor = d.pop("tips_minor")

        refunds_minor = d.pop("refunds_minor")

        net_payout_minor = d.pop("net_payout_minor")

        def _parse_avg_ticket_minor(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        avg_ticket_minor = _parse_avg_ticket_minor(d.pop("avg_ticket_minor"))

        data_status = SalesBucketDtoDataStatus(d.pop("data_status"))

        period_start = d.pop("period_start")

        sales_bucket_dto = cls(
            orders=orders,
            settled_orders=settled_orders,
            provisional_orders=provisional_orders,
            gross_sales_minor=gross_sales_minor,
            discounts_minor=discounts_minor,
            uber_fee_minor=uber_fee_minor,
            commission_pct=commission_pct,
            taxes_minor=taxes_minor,
            tips_minor=tips_minor,
            refunds_minor=refunds_minor,
            net_payout_minor=net_payout_minor,
            avg_ticket_minor=avg_ticket_minor,
            data_status=data_status,
            period_start=period_start,
        )

        sales_bucket_dto.additional_properties = d
        return sales_bucket_dto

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
