from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.connection_status import ConnectionStatus
from ..models.platform import Platform

T = TypeVar("T", bound="PlatformConnectionDto")


@_attrs_define
class PlatformConnectionDto:
    """
    Attributes:
        branch_id (UUID): Id de la sucursal. Example: 7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.
        platform (Platform):
        status (ConnectionStatus):
        external_store_id (None | str): Id de la tienda en la plataforma; null si aun no se elige. Example: store-1.
        connected_at (datetime.datetime | None):  Example: 2026-11-26T15:00:00.000Z.
        last_sync_at (datetime.datetime | None): Ultima sincronizacion con la plataforma.
        last_error (None | str): Ultimo error saneado (nunca contiene tokens).
    """

    branch_id: UUID
    platform: Platform
    status: ConnectionStatus
    external_store_id: None | str
    connected_at: datetime.datetime | None
    last_sync_at: datetime.datetime | None
    last_error: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        branch_id = str(self.branch_id)

        platform = self.platform.value

        status = self.status.value

        external_store_id: None | str
        external_store_id = self.external_store_id

        connected_at: None | str
        if isinstance(self.connected_at, datetime.datetime):
            connected_at = self.connected_at.isoformat()
        else:
            connected_at = self.connected_at

        last_sync_at: None | str
        if isinstance(self.last_sync_at, datetime.datetime):
            last_sync_at = self.last_sync_at.isoformat()
        else:
            last_sync_at = self.last_sync_at

        last_error: None | str
        last_error = self.last_error

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "branch_id": branch_id,
                "platform": platform,
                "status": status,
                "external_store_id": external_store_id,
                "connected_at": connected_at,
                "last_sync_at": last_sync_at,
                "last_error": last_error,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        branch_id = UUID(d.pop("branch_id"))

        platform = Platform(d.pop("platform"))

        status = ConnectionStatus(d.pop("status"))

        def _parse_external_store_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        external_store_id = _parse_external_store_id(d.pop("external_store_id"))

        def _parse_connected_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                connected_at_type_0 = datetime.datetime.fromisoformat(data)

                return connected_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        connected_at = _parse_connected_at(d.pop("connected_at"))

        def _parse_last_sync_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                last_sync_at_type_0 = datetime.datetime.fromisoformat(data)

                return last_sync_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        last_sync_at = _parse_last_sync_at(d.pop("last_sync_at"))

        def _parse_last_error(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        last_error = _parse_last_error(d.pop("last_error"))

        platform_connection_dto = cls(
            branch_id=branch_id,
            platform=platform,
            status=status,
            external_store_id=external_store_id,
            connected_at=connected_at,
            last_sync_at=last_sync_at,
            last_error=last_error,
        )

        platform_connection_dto.additional_properties = d
        return platform_connection_dto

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
