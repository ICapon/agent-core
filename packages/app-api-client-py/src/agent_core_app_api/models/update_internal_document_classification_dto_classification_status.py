from enum import StrEnum


class UpdateInternalDocumentClassificationDtoClassificationStatus(StrEnum):
    CLASSIFIED = "classified"
    FAILED = "failed"
    NEEDS_REVIEW = "needs_review"

    def __str__(self) -> str:
        return str(self.value)
