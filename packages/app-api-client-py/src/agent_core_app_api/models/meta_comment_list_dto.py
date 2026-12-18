from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..models.meta_comment_list_dto_status import MetaCommentListDtoStatus

if TYPE_CHECKING:
    from ..models.meta_comment_dto import MetaCommentDto


T = TypeVar("T", bound="MetaCommentListDto")


@_attrs_define
class MetaCommentListDto:
    """
    Attributes:
        status (MetaCommentListDtoStatus): `ok` = leidos; `unsupported` = sin conexion, permiso `pages_read_engagement`
            o Pagina seleccionada; `error` = Meta fallo. Example: ok.
        detail (None | str): Motivo legible cuando no es `ok`.
        comments (list[MetaCommentDto]): Comentarios de primer nivel, los mas recientes primero.
    """

    status: MetaCommentListDtoStatus
    detail: None | str
    comments: list[MetaCommentDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        status = self.status.value

        detail: None | str
        detail = self.detail

        comments = []
        for comments_item_data in self.comments:
            comments_item = comments_item_data.to_dict()
            comments.append(comments_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "status": status,
                "detail": detail,
                "comments": comments,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.meta_comment_dto import MetaCommentDto

        d = dict(src_dict)
        status = MetaCommentListDtoStatus(d.pop("status"))

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))

        comments = []
        _comments = d.pop("comments")
        for comments_item_data in _comments:
            comments_item = MetaCommentDto.from_dict(comments_item_data)

            comments.append(comments_item)

        meta_comment_list_dto = cls(
            status=status,
            detail=detail,
            comments=comments,
        )

        meta_comment_list_dto.additional_properties = d
        return meta_comment_list_dto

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
