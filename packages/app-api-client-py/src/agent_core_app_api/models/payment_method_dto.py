from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.payment_method_dto_account import PaymentMethodDtoAccount

T = TypeVar("T", bound="PaymentMethodDto")


@_attrs_define
class PaymentMethodDto:
    """
    Attributes:
        id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        name (str):  Example: Efectivo.
        is_cash (bool): Cuenta como efectivo para el corte de caja. Example: True.
        account (PaymentMethodDtoAccount):
        is_active (bool):  Example: True.
    """

    id: UUID
    name: str
    is_cash: bool
    account: PaymentMethodDtoAccount
    is_active: bool
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        name = self.name

        is_cash = self.is_cash

        account = self.account.value

        is_active = self.is_active

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "name": name,
                "is_cash": is_cash,
                "account": account,
                "is_active": is_active,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        name = d.pop("name")

        is_cash = d.pop("is_cash")

        account = PaymentMethodDtoAccount(d.pop("account"))

        is_active = d.pop("is_active")

        payment_method_dto = cls(
            id=id,
            name=name,
            is_cash=is_cash,
            account=account,
            is_active=is_active,
        )

        payment_method_dto.additional_properties = d
        return payment_method_dto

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
