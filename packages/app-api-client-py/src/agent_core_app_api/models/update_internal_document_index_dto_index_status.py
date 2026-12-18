from enum import StrEnum


class UpdateInternalDocumentIndexDtoIndexStatus(StrEnum):
    FAILED = "failed"
    INDEXED = "indexed"
    PURGED = "purged"

    def __str__(self) -> str:
        return str(self.value)
