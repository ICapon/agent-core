from enum import StrEnum


class DocumentJobConflictResponseDtoCode(StrEnum):
    CLAIM_MISMATCH = "claim_mismatch"
    DOCUMENT_DELETED = "document_deleted"
    DOCUMENT_EDITED = "document_edited"

    def __str__(self) -> str:
        return str(self.value)
