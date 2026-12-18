from enum import StrEnum


class DocumentExtractedMetaDtoSuggestedAction(StrEnum):
    INDEX_ONLY = "index_only"
    MANUAL_REVIEW = "manual_review"
    PROPOSE_ACTION = "propose_action"

    def __str__(self) -> str:
        return str(self.value)
