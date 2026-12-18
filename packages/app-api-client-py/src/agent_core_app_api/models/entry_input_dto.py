from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.entry_input_dto_status import EntryInputDtoStatus
from ..models.entry_input_dto_type import EntryInputDtoType
from ..types import UNSET, Unset

T = TypeVar("T", bound="EntryInputDto")


@_attrs_define
class EntryInputDto:
    """
    Attributes:
        date (str):  Example: 2026-12-03.
        type_ (EntryInputDtoType):
        amount (str): Mayor que 0, hasta 2 decimales. Example: 1884.00.
        category_id (UUID):
        payment_method_id (UUID):
        counterparty_id (UUID | Unset):
        description (str | Unset):  Example: Carne para birria.
        status (EntryInputDtoStatus | Unset):  Default: EntryInputDtoStatus.PAID.
        paid_at (str | Unset): Solo para `paid`; por defecto igual a `date`. Example: 2026-12-03.
        receipt_media_id (UUID | Unset): Comprobante ya subido que respalda el movimiento: imagen `finance_receipt`
            (`uploadMedia` / `createMediaUpload`) o documento `finance_document` clasificado como `expense_receipt` o
            `supplier_invoice` (422 si no). Mientras el movimiento exista, el documento no se puede borrar.
    """

    date: str
    type_: EntryInputDtoType
    amount: str
    category_id: UUID
    payment_method_id: UUID
    counterparty_id: UUID | Unset = UNSET
    description: str | Unset = UNSET
    status: EntryInputDtoStatus | Unset = EntryInputDtoStatus.PAID
    paid_at: str | Unset = UNSET
    receipt_media_id: UUID | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        date = self.date

        type_ = self.type_.value

        amount = self.amount

        category_id = str(self.category_id)

        payment_method_id = str(self.payment_method_id)

        counterparty_id: str | Unset = UNSET
        if not isinstance(self.counterparty_id, Unset):
            counterparty_id = str(self.counterparty_id)

        description = self.description

        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value

        paid_at = self.paid_at

        receipt_media_id: str | Unset = UNSET
        if not isinstance(self.receipt_media_id, Unset):
            receipt_media_id = str(self.receipt_media_id)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "date": date,
                "type": type_,
                "amount": amount,
                "category_id": category_id,
                "payment_method_id": payment_method_id,
            }
        )
        if counterparty_id is not UNSET:
            field_dict["counterparty_id"] = counterparty_id
        if description is not UNSET:
            field_dict["description"] = description
        if status is not UNSET:
            field_dict["status"] = status
        if paid_at is not UNSET:
            field_dict["paid_at"] = paid_at
        if receipt_media_id is not UNSET:
            field_dict["receipt_media_id"] = receipt_media_id

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        date = d.pop("date")

        type_ = EntryInputDtoType(d.pop("type"))

        amount = d.pop("amount")

        category_id = UUID(d.pop("category_id"))

        payment_method_id = UUID(d.pop("payment_method_id"))

        _counterparty_id = d.pop("counterparty_id", UNSET)
        counterparty_id: UUID | Unset
        if isinstance(_counterparty_id, Unset):
            counterparty_id = UNSET
        else:
            counterparty_id = UUID(_counterparty_id)

        description = d.pop("description", UNSET)

        _status = d.pop("status", UNSET)
        status: EntryInputDtoStatus | Unset
        if isinstance(_status, Unset):
            status = UNSET
        else:
            status = EntryInputDtoStatus(_status)

        paid_at = d.pop("paid_at", UNSET)

        _receipt_media_id = d.pop("receipt_media_id", UNSET)
        receipt_media_id: UUID | Unset
        if isinstance(_receipt_media_id, Unset):
            receipt_media_id = UNSET
        else:
            receipt_media_id = UUID(_receipt_media_id)

        entry_input_dto = cls(
            date=date,
            type_=type_,
            amount=amount,
            category_id=category_id,
            payment_method_id=payment_method_id,
            counterparty_id=counterparty_id,
            description=description,
            status=status,
            paid_at=paid_at,
            receipt_media_id=receipt_media_id,
        )

        entry_input_dto.additional_properties = d
        return entry_input_dto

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
