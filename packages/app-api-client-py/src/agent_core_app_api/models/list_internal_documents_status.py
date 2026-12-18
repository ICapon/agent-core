from enum import StrEnum


class ListInternalDocumentsStatus(StrEnum):
    CLASSIFIED = "classified"
    CONFIRMED = "confirmed"
    FAILED = "failed"
    NEEDS_REVIEW = "needs_review"
    PENDING = "pending"

    def __str__(self) -> str:
        return str(self.value)
