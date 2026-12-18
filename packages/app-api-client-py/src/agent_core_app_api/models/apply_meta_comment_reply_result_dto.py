from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.apply_meta_comment_reply_result_dto_status import (
    ApplyMetaCommentReplyResultDtoStatus,
)

T = TypeVar("T", bound="ApplyMetaCommentReplyResultDto")


@_attrs_define
class ApplyMetaCommentReplyResultDto:
    """
    Attributes:
        status (ApplyMetaCommentReplyResultDtoStatus): `applied` = respuesta publicada (Meta devolvio su id);
            `unsupported` = no hay conexion, permiso `pages_manage_engagement` o Pagina seleccionada (no se intento);
            `error` = Meta fallo o el resultado es incierto. Example: applied.
        detail (None | str): Motivo legible cuando no es `applied`.
        external_comment_id (None | str): Id en Meta de la respuesta publicada. Example: 5566778899_1122334455_9988.
    """

    status: ApplyMetaCommentReplyResultDtoStatus
    detail: None | str
    external_comment_id: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        status = self.status.value

        detail: None | str
        detail = self.detail

        external_comment_id: None | str
        external_comment_id = self.external_comment_id

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "status": status,
                "detail": detail,
                "external_comment_id": external_comment_id,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        status = ApplyMetaCommentReplyResultDtoStatus(d.pop("status"))

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))

        def _parse_external_comment_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        external_comment_id = _parse_external_comment_id(d.pop("external_comment_id"))

        apply_meta_comment_reply_result_dto = cls(
            status=status,
            detail=detail,
            external_comment_id=external_comment_id,
        )

        apply_meta_comment_reply_result_dto.additional_properties = d
        return apply_meta_comment_reply_result_dto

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
