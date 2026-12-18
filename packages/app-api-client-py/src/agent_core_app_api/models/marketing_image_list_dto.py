from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Self, TypeVar

from attrs import define as _attrs_define
from attrs import field as _attrs_field

if TYPE_CHECKING:
    from ..models.marketing_image_dto import MarketingImageDto


T = TypeVar("T", bound="MarketingImageListDto")


@_attrs_define
class MarketingImageListDto:
    """
    Attributes:
        images (list[MarketingImageDto]): Imagenes de la biblioteca que se pueden publicar (tipo `marketing_post`,
            JPG/PNG), las mas recientes primero, maximo 30.
    """

    images: list[MarketingImageDto]
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        images = []
        for images_item_data in self.images:
            images_item = images_item_data.to_dict()
            images.append(images_item)

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "images": images,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        from ..models.marketing_image_dto import MarketingImageDto

        d = dict(src_dict)
        images = []
        _images = d.pop("images")
        for images_item_data in _images:
            images_item = MarketingImageDto.from_dict(images_item_data)

            images.append(images_item)

        marketing_image_list_dto = cls(
            images=images,
        )

        marketing_image_list_dto.additional_properties = d
        return marketing_image_list_dto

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
