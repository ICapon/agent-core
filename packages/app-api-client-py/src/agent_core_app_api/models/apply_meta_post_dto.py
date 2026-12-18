from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

T = TypeVar("T", bound="ApplyMetaPostDto")


@_attrs_define
class ApplyMetaPostDto:
    """
    Attributes:
        proposal_id (UUID): Id de la propuesta aprobada. Es la clave de idempotencia: repetirlo nunca publica dos veces.
            Example: 9d3f4c1e-6a2b-4e8f-9c0d-1a2b3c4d5e6f.
        message (str): Texto del post, tal como lo aprobo la persona. Example: Hoy 2x1 en nuestros productos. ¡Te
            esperamos!.
        media_asset_id (UUID | Unset): Imagen de la biblioteca (`marketing_post`, JPG/PNG, max. 8 MB) a publicar junto
            con el texto, que pasa a ser el pie de foto. Sin ella el post es solo texto. Example:
            3c5d7e9f-1a2b-4c3d-8e4f-5a6b7c8d9e0f.
    """

    proposal_id: UUID
    message: str
    media_asset_id: UUID | Unset = UNSET
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        proposal_id = str(self.proposal_id)

        message = self.message

        media_asset_id: str | Unset = UNSET
        if not isinstance(self.media_asset_id, Unset):
            media_asset_id = str(self.media_asset_id)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "proposal_id": proposal_id,
                "message": message,
            }
        )
        if media_asset_id is not UNSET:
            field_dict["media_asset_id"] = media_asset_id

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        proposal_id = UUID(d.pop("proposal_id"))

        message = d.pop("message")

        _media_asset_id = d.pop("media_asset_id", UNSET)
        media_asset_id: UUID | Unset
        if isinstance(_media_asset_id, Unset):
            media_asset_id = UNSET
        else:
            media_asset_id = UUID(_media_asset_id)

        apply_meta_post_dto = cls(
            proposal_id=proposal_id,
            message=message,
            media_asset_id=media_asset_id,
        )

        apply_meta_post_dto.additional_properties = d
        return apply_meta_post_dto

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
