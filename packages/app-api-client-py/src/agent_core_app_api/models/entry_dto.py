from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.entry_dto_source import EntryDtoSource
from ..models.entry_dto_status import EntryDtoStatus
from ..models.entry_dto_type import EntryDtoType

T = TypeVar("T", bound="EntryDto")


@_attrs_define
class EntryDto:
    """
    Attributes:
        id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        restaurant_id (UUID):
        date (str): Dia del movimiento (YYYY-MM-DD). Example: 2026-12-03.
        type_ (EntryDtoType):
        amount (str): Monto decimal como string. Example: 1884.00.
        category_id (UUID):
        payment_method_id (UUID):
        counterparty_id (None | UUID):
        description (str):  Example: Carne para birria.
        status (EntryDtoStatus):
        paid_at (None | str):  Example: 2026-12-03.
        source (EntryDtoSource):
        receipt_media_id (None | UUID): Comprobante del movimiento, si hay: foto `finance_receipt` de la biblioteca de
            media o documento `finance_document` clasificado como `expense_receipt`/`supplier_invoice`.
        created_at (str):  Example: 2026-12-03T18:00:00.000Z.
    """

    id: UUID
    restaurant_id: UUID
    date: str
    type_: EntryDtoType
    amount: str
    category_id: UUID
    payment_method_id: UUID
    counterparty_id: None | UUID
    description: str
    status: EntryDtoStatus
    paid_at: None | str
    source: EntryDtoSource
    receipt_media_id: None | UUID
    created_at: str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        restaurant_id = str(self.restaurant_id)

        date = self.date

        type_ = self.type_.value

        amount = self.amount

        category_id = str(self.category_id)

        payment_method_id = str(self.payment_method_id)

        counterparty_id: None | str
        if isinstance(self.counterparty_id, UUID):
            counterparty_id = str(self.counterparty_id)
        else:
            counterparty_id = self.counterparty_id

        description = self.description

        status = self.status.value

        paid_at: None | str
        paid_at = self.paid_at

        source = self.source.value

        receipt_media_id: None | str
        if isinstance(self.receipt_media_id, UUID):
            receipt_media_id = str(self.receipt_media_id)
        else:
            receipt_media_id = self.receipt_media_id

        created_at = self.created_at

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "restaurant_id": restaurant_id,
                "date": date,
                "type": type_,
                "amount": amount,
                "category_id": category_id,
                "payment_method_id": payment_method_id,
                "counterparty_id": counterparty_id,
                "description": description,
                "status": status,
                "paid_at": paid_at,
                "source": source,
                "receipt_media_id": receipt_media_id,
                "created_at": created_at,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        restaurant_id = UUID(d.pop("restaurant_id"))

        date = d.pop("date")

        type_ = EntryDtoType(d.pop("type"))

        amount = d.pop("amount")

        category_id = UUID(d.pop("category_id"))

        payment_method_id = UUID(d.pop("payment_method_id"))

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

        description = d.pop("description")

        status = EntryDtoStatus(d.pop("status"))

        def _parse_paid_at(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        paid_at = _parse_paid_at(d.pop("paid_at"))

        source = EntryDtoSource(d.pop("source"))

        def _parse_receipt_media_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                receipt_media_id_type_0 = UUID(data)

                return receipt_media_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        receipt_media_id = _parse_receipt_media_id(d.pop("receipt_media_id"))

        created_at = d.pop("created_at")

        entry_dto = cls(
            id=id,
            restaurant_id=restaurant_id,
            date=date,
            type_=type_,
            amount=amount,
            category_id=category_id,
            payment_method_id=payment_method_id,
            counterparty_id=counterparty_id,
            description=description,
            status=status,
            paid_at=paid_at,
            source=source,
            receipt_media_id=receipt_media_id,
            created_at=created_at,
        )

        entry_dto.additional_properties = d
        return entry_dto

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
