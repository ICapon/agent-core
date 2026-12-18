from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.draft_dto_status import DraftDtoStatus

if TYPE_CHECKING:
    from ..models.entry_dto import EntryDto
    from ..models.entry_input_dto import EntryInputDto


T = TypeVar("T", bound="DraftDto")


@_attrs_define
class DraftDto:
    """
    Attributes:
        id (UUID):
        restaurant_id (UUID):
        status (DraftDtoStatus):
        expires_at (str): Pasada esta hora el borrador ya no se puede confirmar. Example: 2026-12-03T18:30:00.000Z.
        entries (list[EntryInputDto]): Movimientos propuestos, ya validados.
        warnings (list[str]): Avisos no bloqueantes (monto atipico, fecha lejana) que el agente debe mostrar antes de
            pedir confirmacion. Example: ['El monto es 10 veces mayor que el promedio de la categoria'].
        created (list[EntryDto]): Movimientos creados (solo tras confirmar).
    """

    id: UUID
    restaurant_id: UUID
    status: DraftDtoStatus
    expires_at: str
    entries: list[EntryInputDto]
    warnings: list[str]
    created: list[EntryDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        restaurant_id = str(self.restaurant_id)

        status = self.status.value

        expires_at = self.expires_at

        entries = []
        for entries_item_data in self.entries:
            entries_item = entries_item_data.to_dict()
            entries.append(entries_item)

        warnings = self.warnings

        created = []
        for created_item_data in self.created:
            created_item = created_item_data.to_dict()
            created.append(created_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "restaurant_id": restaurant_id,
                "status": status,
                "expires_at": expires_at,
                "entries": entries,
                "warnings": warnings,
                "created": created,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.entry_dto import EntryDto
        from ..models.entry_input_dto import EntryInputDto

        d = dict(src_dict)
        id = UUID(d.pop("id"))

        restaurant_id = UUID(d.pop("restaurant_id"))

        status = DraftDtoStatus(d.pop("status"))

        expires_at = d.pop("expires_at")

        entries = []
        _entries = d.pop("entries")
        for entries_item_data in _entries:
            entries_item = EntryInputDto.from_dict(entries_item_data)

            entries.append(entries_item)

        warnings = cast(list[str], d.pop("warnings"))

        created = []
        _created = d.pop("created")
        for created_item_data in _created:
            created_item = EntryDto.from_dict(created_item_data)

            created.append(created_item)

        draft_dto = cls(
            id=id,
            restaurant_id=restaurant_id,
            status=status,
            expires_at=expires_at,
            entries=entries,
            warnings=warnings,
            created=created,
        )

        draft_dto.additional_properties = d
        return draft_dto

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
