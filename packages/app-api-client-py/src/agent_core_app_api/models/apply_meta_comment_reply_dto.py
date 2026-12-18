from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar
from uuid import UUID

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="ApplyMetaCommentReplyDto")


@_attrs_define
class ApplyMetaCommentReplyDto:
    """
    Attributes:
        proposal_id (UUID): Id de la propuesta aprobada. Es la clave de idempotencia: repetirlo nunca responde dos
            veces. Example: 9d3f4c1e-6a2b-4e8f-9c0d-1a2b3c4d5e6f.
        comment_id (str): Id en Meta del comentario a responder (el `id` que devuelve `listMetaPostComments`). Example:
            5566778899_1122334455.
        message (str): Texto de la respuesta, tal como lo aprobo la persona. Example: Abrimos hasta las 11 pm. ¡Te
            esperamos!.
    """

    proposal_id: UUID
    comment_id: str
    message: str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        proposal_id = str(self.proposal_id)

        comment_id = self.comment_id

        message = self.message

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "proposal_id": proposal_id,
                "comment_id": comment_id,
                "message": message,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        proposal_id = UUID(d.pop("proposal_id"))

        comment_id = d.pop("comment_id")

        message = d.pop("message")

        apply_meta_comment_reply_dto = cls(
            proposal_id=proposal_id,
            comment_id=comment_id,
            message=message,
        )

        apply_meta_comment_reply_dto.additional_properties = d
        return apply_meta_comment_reply_dto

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
