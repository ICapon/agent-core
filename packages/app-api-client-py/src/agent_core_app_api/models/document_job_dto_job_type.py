from enum import StrEnum


class DocumentJobDtoJobType(StrEnum):
    CLASSIFY = "classify"
    DELETE_INDEX = "delete_index"
    SYNC_METADATA = "sync_metadata"

    def __str__(self) -> str:
        return str(self.value)
