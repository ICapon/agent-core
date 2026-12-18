from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.apply_meta_post_result_dto_status import ApplyMetaPostResultDtoStatus

T = TypeVar("T", bound="ApplyMetaPostResultDto")


@_attrs_define
class ApplyMetaPostResultDto:
    """
    Attributes:
        status (ApplyMetaPostResultDtoStatus): `applied` = publicado y verificado en la Pagina; `unsupported` = no hay
            conexion, permiso o Pagina seleccionada (no se intento); `error` = Meta fallo o no se pudo verificar. Example:
            applied.
        detail (None | str): Motivo legible cuando no es `applied`.
        external_post_id (None | str): Id del post en Meta. Example: 1029384756_5566778899.
        permalink_url (None | str): Enlace al post. Example: https://www.facebook.com/1029384756/posts/5566778899.
    """

    status: ApplyMetaPostResultDtoStatus
    detail: None | str
    external_post_id: None | str
    permalink_url: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        status = self.status.value

        detail: None | str
        detail = self.detail

        external_post_id: None | str
        external_post_id = self.external_post_id

        permalink_url: None | str
        permalink_url = self.permalink_url

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "status": status,
                "detail": detail,
                "external_post_id": external_post_id,
                "permalink_url": permalink_url,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        status = ApplyMetaPostResultDtoStatus(d.pop("status"))

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))

        def _parse_external_post_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        external_post_id = _parse_external_post_id(d.pop("external_post_id"))

        def _parse_permalink_url(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        permalink_url = _parse_permalink_url(d.pop("permalink_url"))

        apply_meta_post_result_dto = cls(
            status=status,
            detail=detail,
            external_post_id=external_post_id,
            permalink_url=permalink_url,
        )

        apply_meta_post_result_dto.additional_properties = d
        return apply_meta_post_result_dto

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
