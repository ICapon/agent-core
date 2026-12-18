from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

if TYPE_CHECKING:
    from ..models.entry_input_dto import EntryInputDto


T = TypeVar("T", bound="CreateDraftDto")


@_attrs_define
class CreateDraftDto:
    """
    Attributes:
        restaurant_id (UUID):
        entries (list[EntryInputDto]):
        conversation_id (str | Unset):  Example: thread-42.
        message_id (str | Unset):  Example: msg-123.
    """

    restaurant_id: UUID
    entries: list[EntryInputDto]
    conversation_id: str | Unset = UNSET
    message_id: str | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        restaurant_id = str(self.restaurant_id)

        entries = []
        for entries_item_data in self.entries:
            entries_item = entries_item_data.to_dict()
            entries.append(entries_item)

        conversation_id = self.conversation_id

        message_id = self.message_id

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "restaurant_id": restaurant_id,
                "entries": entries,
            }
        )
        if conversation_id is not UNSET:
            field_dict["conversation_id"] = conversation_id
        if message_id is not UNSET:
            field_dict["message_id"] = message_id

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.entry_input_dto import EntryInputDto

        d = dict(src_dict)
        restaurant_id = UUID(d.pop("restaurant_id"))

        entries = []
        _entries = d.pop("entries")
        for entries_item_data in _entries:
            entries_item = EntryInputDto.from_dict(entries_item_data)

            entries.append(entries_item)

        conversation_id = d.pop("conversation_id", UNSET)

        message_id = d.pop("message_id", UNSET)

        create_draft_dto = cls(
            restaurant_id=restaurant_id,
            entries=entries,
            conversation_id=conversation_id,
            message_id=message_id,
        )

        create_draft_dto.additional_properties = d
        return create_draft_dto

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
