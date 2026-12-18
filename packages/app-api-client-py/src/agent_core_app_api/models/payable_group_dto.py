from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="PayableGroupDto")


@_attrs_define
class PayableGroupDto:
    """
    Attributes:
        counterparty_id (None | UUID): null = pendientes sin proveedor.
        counterparty_name (str):  Example: Su Karne.
        total (str):  Example: 3200.00.
        count (float):  Example: 2.
        oldest_date (str): Fecha del pendiente mas antiguo. Example: 2026-11-28.
    """

    counterparty_id: None | UUID
    counterparty_name: str
    total: str
    count: float
    oldest_date: str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        counterparty_id: None | str
        if isinstance(self.counterparty_id, UUID):
            counterparty_id = str(self.counterparty_id)
        else:
            counterparty_id = self.counterparty_id

        counterparty_name = self.counterparty_name

        total = self.total

        count = self.count

        oldest_date = self.oldest_date

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "counterparty_id": counterparty_id,
                "counterparty_name": counterparty_name,
                "total": total,
                "count": count,
                "oldest_date": oldest_date,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)

        def _parse_counterparty_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                counterparty_id_type_0 = UUID(data)

                return counterparty_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        counterparty_id = _parse_counterparty_id(d.pop("counterparty_id"))

        counterparty_name = d.pop("counterparty_name")

        total = d.pop("total")

        count = d.pop("count")

        oldest_date = d.pop("oldest_date")

        payable_group_dto = cls(
            counterparty_id=counterparty_id,
            counterparty_name=counterparty_name,
            total=total,
            count=count,
            oldest_date=oldest_date,
        )

        payable_group_dto.additional_properties = d
        return payable_group_dto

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
