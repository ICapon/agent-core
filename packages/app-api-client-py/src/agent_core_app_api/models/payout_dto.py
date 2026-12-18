from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.payout_dto_data_status import PayoutDtoDataStatus

T = TypeVar("T", bound="PayoutDto")


@_attrs_define
class PayoutDto:
    """
    Attributes:
        branch_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        payout_key (str): Id del payout de Uber o `inicio_fin` del periodo. Example: PO-1.
        period_start (None | str):  Example: 2026-11-16.
        period_end (None | str):  Example: 2026-11-22.
        paid_at (None | str): Fecha de pago. Example: 2026-11-26.
        currency (str):  Example: MXN.
        gross_minor (float): Importe en unidades menores (centavos) como entero. Example: 150050.
        fees_minor (float): Importe en unidades menores (centavos) como entero. Example: 37513.
        net_payout_minor (float): Importe en unidades menores (centavos) como entero. Example: 113537.
        data_status (PayoutDtoDataStatus): Los payouts vienen del Payout Summary de Uber: siempre asentados. Example:
            settled.
    """

    branch_id: UUID
    payout_key: str
    period_start: None | str
    period_end: None | str
    paid_at: None | str
    currency: str
    gross_minor: float
    fees_minor: float
    net_payout_minor: float
    data_status: PayoutDtoDataStatus
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        payout_key = self.payout_key

        period_start: None | str
        period_start = self.period_start

        period_end: None | str
        period_end = self.period_end

        paid_at: None | str
        paid_at = self.paid_at

        currency = self.currency

        gross_minor = self.gross_minor

        fees_minor = self.fees_minor

        net_payout_minor = self.net_payout_minor

        data_status = self.data_status.value

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "payout_key": payout_key,
                "period_start": period_start,
                "period_end": period_end,
                "paid_at": paid_at,
                "currency": currency,
                "gross_minor": gross_minor,
                "fees_minor": fees_minor,
                "net_payout_minor": net_payout_minor,
                "data_status": data_status,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        payout_key = d.pop("payout_key")

        def _parse_period_start(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        period_start = _parse_period_start(d.pop("period_start"))

        def _parse_period_end(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        period_end = _parse_period_end(d.pop("period_end"))

        def _parse_paid_at(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        paid_at = _parse_paid_at(d.pop("paid_at"))

        currency = d.pop("currency")

        gross_minor = d.pop("gross_minor")

        fees_minor = d.pop("fees_minor")

        net_payout_minor = d.pop("net_payout_minor")

        data_status = PayoutDtoDataStatus(d.pop("data_status"))

        payout_dto = cls(
            branch_id=branch_id,
            payout_key=payout_key,
            period_start=period_start,
            period_end=period_end,
            paid_at=paid_at,
            currency=currency,
            gross_minor=gross_minor,
            fees_minor=fees_minor,
            net_payout_minor=net_payout_minor,
            data_status=data_status,
        )

        payout_dto.additional_properties = d
        return payout_dto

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
