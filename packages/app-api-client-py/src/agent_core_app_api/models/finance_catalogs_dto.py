from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.category_dto import CategoryDto
    from ..models.counterparty_dto import CounterpartyDto
    from ..models.payment_method_dto import PaymentMethodDto


T = TypeVar("T", bound="FinanceCatalogsDto")


@_attrs_define
class FinanceCatalogsDto:
    """
    Attributes:
        categories (list[CategoryDto]):
        payment_methods (list[PaymentMethodDto]):
        counterparties (list[CounterpartyDto]):
    """

    categories: list[CategoryDto]
    payment_methods: list[PaymentMethodDto]
    counterparties: list[CounterpartyDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        categories = []
        for categories_item_data in self.categories:
            categories_item = categories_item_data.to_dict()
            categories.append(categories_item)

        payment_methods = []
        for payment_methods_item_data in self.payment_methods:
            payment_methods_item = payment_methods_item_data.to_dict()
            payment_methods.append(payment_methods_item)

        counterparties = []
        for counterparties_item_data in self.counterparties:
            counterparties_item = counterparties_item_data.to_dict()
            counterparties.append(counterparties_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "categories": categories,
                "payment_methods": payment_methods,
                "counterparties": counterparties,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.category_dto import CategoryDto
        from ..models.counterparty_dto import CounterpartyDto
        from ..models.payment_method_dto import PaymentMethodDto

        d = dict(src_dict)
        categories = []
        _categories = d.pop("categories")
        for categories_item_data in _categories:
            categories_item = CategoryDto.from_dict(categories_item_data)

            categories.append(categories_item)

        payment_methods = []
        _payment_methods = d.pop("payment_methods")
        for payment_methods_item_data in _payment_methods:
            payment_methods_item = PaymentMethodDto.from_dict(payment_methods_item_data)

            payment_methods.append(payment_methods_item)

        counterparties = []
        _counterparties = d.pop("counterparties")
        for counterparties_item_data in _counterparties:
            counterparties_item = CounterpartyDto.from_dict(counterparties_item_data)

            counterparties.append(counterparties_item)

        finance_catalogs_dto = cls(
            categories=categories,
            payment_methods=payment_methods,
            counterparties=counterparties,
        )

        finance_catalogs_dto.additional_properties = d
        return finance_catalogs_dto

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
