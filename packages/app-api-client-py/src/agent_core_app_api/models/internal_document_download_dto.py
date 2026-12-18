from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Self, TypeVar, cast

from attrs import define as _attrs_define
from attrs import field as _attrs_field

T = TypeVar("T", bound="InternalDocumentDownloadDto")


@_attrs_define
class InternalDocumentDownloadDto:
    """
    Attributes:
        url (str): GET presignado del original. Example: https://BUCKET.s3.us-
            east-1.amazonaws.com/prod/.../original.pdf?X-Amz-Signature=....
        expires_in (float): Segundos de vigencia (`DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`). Example: 900.
        content_type (str):  Example: application/pdf.
        size_bytes (float):  Example: 184320.
        checksum_sha256 (None | str):  Example: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.
        original_filename (None | str):  Example: factura-1042.pdf.
    """

    url: str
    expires_in: float
    content_type: str
    size_bytes: float
    checksum_sha256: None | str
    original_filename: None | str
    additional_properties: dict[str, Any] = _attrs_field(init=False, factory=dict)

    def to_dict(self) -> dict[str, Any]:
        url = self.url

        expires_in = self.expires_in

        content_type = self.content_type

        size_bytes = self.size_bytes

        checksum_sha256: None | str
        checksum_sha256 = self.checksum_sha256

        original_filename: None | str
        original_filename = self.original_filename

        field_dict: dict[str, Any] = {}
        field_dict.update(self.additional_properties)
        field_dict.update(
            {
                "url": url,
                "expires_in": expires_in,
                "content_type": content_type,
                "size_bytes": size_bytes,
                "checksum_sha256": checksum_sha256,
                "original_filename": original_filename,
            }
        )

        return field_dict

    @classmethod
    def from_dict(cls, src_dict: Mapping[str, Any]) -> Self:
        d = dict(src_dict)
        url = d.pop("url")

        expires_in = d.pop("expires_in")

        content_type = d.pop("content_type")

        size_bytes = d.pop("size_bytes")

        def _parse_checksum_sha256(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        checksum_sha256 = _parse_checksum_sha256(d.pop("checksum_sha256"))

        def _parse_original_filename(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        original_filename = _parse_original_filename(d.pop("original_filename"))

        internal_document_download_dto = cls(
            url=url,
            expires_in=expires_in,
            content_type=content_type,
            size_bytes=size_bytes,
            checksum_sha256=checksum_sha256,
            original_filename=original_filename,
        )

        internal_document_download_dto.additional_properties = d
        return internal_document_download_dto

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
