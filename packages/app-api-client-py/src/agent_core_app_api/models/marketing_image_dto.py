from __future__ import annotations

import datetime
from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="MarketingImageDto")


@_attrs_define
class MarketingImageDto:
    """
    Attributes:
        id (UUID):  Example: 3c5d7e9f-1a2b-4c3d-8e4f-5a6b7c8d9e0f.
        filename (None | str): Nombre del archivo original (solo para mostrar). Example: birria-especial.jpg.
        width (float | None):  Example: 1080.
        height (float | None):  Example: 1350.
        content_type (str):  Example: image/jpeg.
        created_at (datetime.datetime):  Example: 2026-12-11T18:30:00.000Z.
    """

    id: UUID
    filename: None | str
    width: float | None
    height: float | None
    content_type: str
    created_at: datetime.datetime
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        filename: None | str
        filename = self.filename

        width: float | None
        width = self.width

        height: float | None
        height = self.height

        content_type = self.content_type

        created_at = self.created_at.isoformat()

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "id": id,
                "filename": filename,
                "width": width,
                "height": height,
                "content_type": content_type,
                "created_at": created_at,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        id = UUID(d.pop("id"))

        def _parse_filename(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        filename = _parse_filename(d.pop("filename"))

        def _parse_width(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        width = _parse_width(d.pop("width"))

        def _parse_height(data: object) -> float | None:
            if data is None:
                return data
            return cast(float | None, data)

        height = _parse_height(d.pop("height"))

        content_type = d.pop("content_type")

        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))

        marketing_image_dto = cls(
            id=id,
            filename=filename,
            width=width,
            height=height,
            content_type=content_type,
            created_at=created_at,
        )

        marketing_image_dto.additional_properties = d
        return marketing_image_dto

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
