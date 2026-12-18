from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.discrepancy_dto_kind import DiscrepancyDtoKind
from ..models.discrepancy_dto_status import DiscrepancyDtoStatus

T = TypeVar("T", bound="DiscrepancyDto")


@_attrs_define
class DiscrepancyDto:
    """
    Attributes:
        id (UUID):  Example: 0b6c1d52-5f0e-4f6a-9d3e-2f1d2b9d7c11.
        branch_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        kind (DiscrepancyDtoKind): `payout_vs_details`: payout de Uber vs suma de pedidos del periodo.
            `webhook_vs_report`: dato provisional vs reporte asentado de un pedido. Example: payout_vs_details.
        period_key (str): Clave del payout, o id del pedido (`webhook_vs_report`). Example: PO-1.
        period_start (None | str):  Example: 2026-11-16.
        period_end (None | str):  Example: 2026-11-22.
        currency (str):  Example: MXN.
        expected_minor (float): Valor esperado (suma de detalle / dato asentado). Importe en unidades menores (centavos)
            como entero. Example: 116037.
        actual_minor (float): Valor observado (payout / provisional). Importe en unidades menores (centavos) como
            entero. Example: 113537.
        diff_minor (float): Observado - esperado. Importe en unidades menores (centavos) como entero. Example: -2500.
        status (DiscrepancyDtoStatus):  Example: open.
        detected_at (datetime.datetime):  Example: 2026-12-02T10:00:00.000Z.
        resolved_at (datetime.datetime | None):
    """

    id: UUID
    branch_id: UUID
    kind: DiscrepancyDtoKind
    period_key: str
    period_start: None | str
    period_end: None | str
    currency: str
    expected_minor: float
    actual_minor: float
    diff_minor: float
    status: DiscrepancyDtoStatus
    detected_at: datetime.datetime
    resolved_at: datetime.datetime | None
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        branch_id = str(self.branch_id)

        kind = self.kind.value

        period_key = self.period_key

        period_start: None | str
        period_start = self.period_start

        period_end: None | str
        period_end = self.period_end

        currency = self.currency

        expected_minor = self.expected_minor

        actual_minor = self.actual_minor

        diff_minor = self.diff_minor

        status = self.status.value

        detected_at = self.detected_at.isoformat()

        resolved_at: None | str
        if isinstance(self.resolved_at, datetime.datetime):
            resolved_at = self.resolved_at.isoformat()
        else:
            resolved_at = self.resolved_at

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "branch_id": branch_id,
                "kind": kind,
                "period_key": period_key,
                "period_start": period_start,
                "period_end": period_end,
                "currency": currency,
                "expected_minor": expected_minor,
                "actual_minor": actual_minor,
                "diff_minor": diff_minor,
                "status": status,
                "detected_at": detected_at,
                "resolved_at": resolved_at,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        branch_id = UUID(d.pop("branch_id"))

        kind = DiscrepancyDtoKind(d.pop("kind"))

        period_key = d.pop("period_key")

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

        currency = d.pop("currency")

        expected_minor = d.pop("expected_minor")

        actual_minor = d.pop("actual_minor")

        diff_minor = d.pop("diff_minor")

        status = DiscrepancyDtoStatus(d.pop("status"))

        detected_at = datetime.datetime.fromisoformat(d.pop("detected_at"))

        def _parse_resolved_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                resolved_at_type_0 = datetime.datetime.fromisoformat(data)

                return resolved_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        resolved_at = _parse_resolved_at(d.pop("resolved_at"))

        discrepancy_dto = cls(
            id=id,
            branch_id=branch_id,
            kind=kind,
            period_key=period_key,
            period_start=period_start,
            period_end=period_end,
            currency=currency,
            expected_minor=expected_minor,
            actual_minor=actual_minor,
            diff_minor=diff_minor,
            status=status,
            detected_at=detected_at,
            resolved_at=resolved_at,
        )

        discrepancy_dto.additional_properties = d
        return discrepancy_dto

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
