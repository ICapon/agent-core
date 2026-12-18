from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.update_entry_dto_status import UpdateEntryDtoStatus
from ..types import UNSET, Unset

if TYPE_CHECKING:
    from ..models.update_entry_dto_counterparty_id_type_0 import (
        UpdateEntryDtoCounterpartyIdType0,
    )


T = TypeVar("T", bound="UpdateEntryDto")


@_attrs_define
class UpdateEntryDto:
    """
    Attributes:
        date (str | Unset):
        amount (str | Unset):  Example: 1100.00.
        category_id (UUID | Unset):
        payment_method_id (UUID | Unset):
        counterparty_id (None | Unset | UpdateEntryDtoCounterpartyIdType0):
        description (str | Unset):
        status (UpdateEntryDtoStatus | Unset):
        paid_at (str | Unset):  Example: 2026-12-04.
        receipt_media_id (None | Unset | UUID): Comprobante que respalda el movimiento (imagen `finance_receipt` o
            documento `finance_document` clasificado como `expense_receipt`/`supplier_invoice`). `null` lo desliga.
    """

    date: str | Unset = UNSET
    amount: str | Unset = UNSET
    category_id: UUID | Unset = UNSET
    payment_method_id: UUID | Unset = UNSET
    counterparty_id: None | Unset | UpdateEntryDtoCounterpartyIdType0 = UNSET
    description: str | Unset = UNSET
    status: UpdateEntryDtoStatus | Unset = UNSET
    paid_at: str | Unset = UNSET
    receipt_media_id: None | Unset | UUID = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        from ..models.update_entry_dto_counterparty_id_type_0 import (
            UpdateEntryDtoCounterpartyIdType0,
        )

        date = self.date

        amount = self.amount

        category_id: str | Unset = UNSET
        if not isinstance(self.category_id, Unset):
            category_id = str(self.category_id)

        payment_method_id: str | Unset = UNSET
        if not isinstance(self.payment_method_id, Unset):
            payment_method_id = str(self.payment_method_id)

        counterparty_id: dict[str, Any] | None | Unset
        if isinstance(self.counterparty_id, Unset):
            counterparty_id = UNSET
        elif isinstance(self.counterparty_id, UpdateEntryDtoCounterpartyIdType0):
            counterparty_id = self.counterparty_id.to_dict()
        else:
            counterparty_id = self.counterparty_id

        description = self.description

        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value

        paid_at = self.paid_at

        receipt_media_id: None | str | Unset
        if isinstance(self.receipt_media_id, Unset):
            receipt_media_id = UNSET
        elif isinstance(self.receipt_media_id, UUID):
            receipt_media_id = str(self.receipt_media_id)
        else:
            receipt_media_id = self.receipt_media_id

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update({})
        if date is not UNSET:
            field_dict["date"] = date
        if amount is not UNSET:
            field_dict["amount"] = amount
        if category_id is not UNSET:
            field_dict["category_id"] = category_id
        if payment_method_id is not UNSET:
            field_dict["payment_method_id"] = payment_method_id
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
        from ..models.update_entry_dto_counterparty_id_type_0 import (
            UpdateEntryDtoCounterpartyIdType0,
        )

        d = dict(src_dict)
        date = d.pop("date", UNSET)

        amount = d.pop("amount", UNSET)

        _category_id = d.pop("category_id", UNSET)
        category_id: UUID | Unset
        if isinstance(_category_id, Unset):
            category_id = UNSET
        else:
            category_id = UUID(_category_id)

        _payment_method_id = d.pop("payment_method_id", UNSET)
        payment_method_id: UUID | Unset
        if isinstance(_payment_method_id, Unset):
            payment_method_id = UNSET
        else:
            payment_method_id = UUID(_payment_method_id)

        def _parse_counterparty_id(
            data: object,
        ) -> None | Unset | UpdateEntryDtoCounterpartyIdType0:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, dict):
                    raise TypeError()
                counterparty_id_type_0 = UpdateEntryDtoCounterpartyIdType0.from_dict(
                    data
                )

                return counterparty_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UpdateEntryDtoCounterpartyIdType0, data)

        counterparty_id = _parse_counterparty_id(d.pop("counterparty_id", UNSET))

        description = d.pop("description", UNSET)

        _status = d.pop("status", UNSET)
        status: UpdateEntryDtoStatus | Unset
        if isinstance(_status, Unset):
            status = UNSET
        else:
            status = UpdateEntryDtoStatus(_status)

        paid_at = d.pop("paid_at", UNSET)

        def _parse_receipt_media_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                receipt_media_id_type_0 = UUID(data)

                return receipt_media_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        receipt_media_id = _parse_receipt_media_id(d.pop("receipt_media_id", UNSET))

        update_entry_dto = cls(
            date=date,
            amount=amount,
            category_id=category_id,
            payment_method_id=payment_method_id,
            counterparty_id=counterparty_id,
            description=description,
            status=status,
            paid_at=paid_at,
            receipt_media_id=receipt_media_id,
        )

        update_entry_dto.additional_properties = d
        return update_entry_dto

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
