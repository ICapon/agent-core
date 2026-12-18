from enum import StrEnum


class DocumentJobDtoKind(StrEnum):
    BUSINESS_DOCUMENT = "business_document"
    DOCUMENT_OTHER = "document_other"
    REPORT = "report"

    def __str__(self) -> str:
        return str(self.value)
