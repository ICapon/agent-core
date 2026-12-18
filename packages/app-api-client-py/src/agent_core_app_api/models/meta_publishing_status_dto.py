from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="MetaPublishingStatusDto")


@_attrs_define
class MetaPublishingStatusDto:
    """
    Attributes:
        can_publish (bool): Si ya se puede publicar en la Pagina: conectado, con el permiso `pages_manage_posts` y con
            una Pagina seleccionada. Example: True.
        page_name (None | str): Nombre de la Pagina seleccionada. Example: Hijos de la Birria TRC.
        reason (None | str): Por que no se puede publicar (para decirselo al usuario); `null` si se puede.
        can_reply (bool): Si ya se pueden responder comentarios como la Pagina: conectado, con el permiso
            `pages_manage_engagement` y con una Pagina seleccionada. Example: True.
        reply_reason (None | str): Por que no se puede responder comentarios; `null` si se puede.
    """

    can_publish: bool
    page_name: None | str
    reason: None | str
    can_reply: bool
    reply_reason: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        can_publish = self.can_publish

        page_name: None | str
        page_name = self.page_name

        reason: None | str
        reason = self.reason

        can_reply = self.can_reply

        reply_reason: None | str
        reply_reason = self.reply_reason

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "can_publish": can_publish,
                "page_name": page_name,
                "reason": reason,
                "can_reply": can_reply,
                "reply_reason": reply_reason,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        can_publish = d.pop("can_publish")

        def _parse_page_name(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        page_name = _parse_page_name(d.pop("page_name"))

        def _parse_reason(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        reason = _parse_reason(d.pop("reason"))

        can_reply = d.pop("can_reply")

        def _parse_reply_reason(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        reply_reason = _parse_reply_reason(d.pop("reply_reason"))

        meta_publishing_status_dto = cls(
            can_publish=can_publish,
            page_name=page_name,
            reason=reason,
            can_reply=can_reply,
            reply_reason=reply_reason,
        )

        meta_publishing_status_dto.additional_properties = d
        return meta_publishing_status_dto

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
