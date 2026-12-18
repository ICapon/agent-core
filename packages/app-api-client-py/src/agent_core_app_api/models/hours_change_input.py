from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.hours_change_input_kind import HoursChangeInputKind
from ..types import UNSET, Unset

T = TypeVar("T", bound="HoursChangeInput")


@_attrs_define
class HoursChangeInput:
    """
    Attributes:
        branch_id (UUID): Sucursal del restaurante. Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
        kind (HoursChangeInputKind): `holiday_hours` = un dia con horario propio (o cerrado); `closure` = cerrado varios
            dias. Example: holiday_hours.
        date (str | Unset): Con `holiday_hours`: fecha local de la tienda (AAAA-MM-DD). Example: 2026-12-24.
        closed (bool | Unset): Con `holiday_hours`: `true` = cerrado todo el dia (ignora `opens`/`closes`). Example:
            False.
        opens (str | Unset): Con `holiday_hours` abierto: hora de apertura HH:mm. Example: 09:00.
        closes (str | Unset): Con `holiday_hours` abierto: hora de cierre HH:mm (posterior a `opens`). Example: 14:00.
        start_date (str | Unset): Con `closure`: primer dia cerrado (AAAA-MM-DD). Example: 2026-12-30.
        end_date (str | Unset): Con `closure`: ultimo dia cerrado, inclusive (maximo 90 dias). Example: 2027-01-02.
    """

    branch_id: UUID
    kind: HoursChangeInputKind
    date: str | Unset = UNSET
    closed: bool | Unset = UNSET
    opens: str | Unset = UNSET
    closes: str | Unset = UNSET
    start_date: str | Unset = UNSET
    end_date: str | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        kind = self.kind.value

        date = self.date

        closed = self.closed

        opens = self.opens

        closes = self.closes

        start_date = self.start_date

        end_date = self.end_date

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "kind": kind,
            }
        )
        if date is not UNSET:
            field_dict["date"] = date
        if closed is not UNSET:
            field_dict["closed"] = closed
        if opens is not UNSET:
            field_dict["opens"] = opens
        if closes is not UNSET:
            field_dict["closes"] = closes
        if start_date is not UNSET:
            field_dict["start_date"] = start_date
        if end_date is not UNSET:
            field_dict["end_date"] = end_date

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        kind = HoursChangeInputKind(d.pop("kind"))

        date = d.pop("date", UNSET)

        closed = d.pop("closed", UNSET)

        opens = d.pop("opens", UNSET)

        closes = d.pop("closes", UNSET)

        start_date = d.pop("start_date", UNSET)

        end_date = d.pop("end_date", UNSET)

        hours_change_input = cls(
            branch_id=branch_id,
            kind=kind,
            date=date,
            closed=closed,
            opens=opens,
            closes=closes,
            start_date=start_date,
            end_date=end_date,
        )

        hours_change_input.additional_properties = d
        return hours_change_input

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
