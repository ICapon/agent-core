from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.sales_summary_dto_granularity import SalesSummaryDtoGranularity

if TYPE_CHECKING:
    from ..models.sales_bucket_dto import SalesBucketDto
    from ..models.sales_metrics_dto import SalesMetricsDto


T = TypeVar("T", bound="SalesSummaryDto")


@_attrs_define
class SalesSummaryDto:
    """
    Attributes:
        currency (str): Moneda del restaurante. Pedidos en otra moneda se excluyen. Example: MXN.
        from_ (str):  Example: 2026-11-01.
        to (str):  Example: 2026-11-30.
        granularity (SalesSummaryDtoGranularity):  Example: week.
        branch_id (None | UUID): Sucursal filtrada, si aplica.
        totals (SalesMetricsDto):
        series (list[SalesBucketDto]): Serie por periodo (solo periodos con pedidos), de mas antiguo a mas reciente.
    """

    currency: str
    from_: str
    to: str
    granularity: SalesSummaryDtoGranularity
    branch_id: None | UUID
    totals: SalesMetricsDto
    series: list[SalesBucketDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        currency = self.currency

        from_ = self.from_

        to = self.to

        granularity = self.granularity.value

        branch_id: None | str
        if isinstance(self.branch_id, UUID):
            branch_id = str(self.branch_id)
        else:
            branch_id = self.branch_id

        totals = self.totals.to_dict()

        series = []
        for series_item_data in self.series:
            series_item = series_item_data.to_dict()
            series.append(series_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "currency": currency,
                "from": from_,
                "to": to,
                "granularity": granularity,
                "branch_id": branch_id,
                "totals": totals,
                "series": series,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.sales_bucket_dto import SalesBucketDto
        from ..models.sales_metrics_dto import SalesMetricsDto

        d = dict(src_dict)
        currency = d.pop("currency")

        from_ = d.pop("from")

        to = d.pop("to")

        granularity = SalesSummaryDtoGranularity(d.pop("granularity"))

        def _parse_branch_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                branch_id_type_0 = UUID(data)

                return branch_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        branch_id = _parse_branch_id(d.pop("branch_id"))

        totals = SalesMetricsDto.from_dict(d.pop("totals"))

        series = []
        _series = d.pop("series")
        for series_item_data in _series:
            series_item = SalesBucketDto.from_dict(series_item_data)

            series.append(series_item)

        sales_summary_dto = cls(
            currency=currency,
            from_=from_,
            to=to,
            granularity=granularity,
            branch_id=branch_id,
            totals=totals,
            series=series,
        )

        sales_summary_dto.additional_properties = d
        return sales_summary_dto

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
