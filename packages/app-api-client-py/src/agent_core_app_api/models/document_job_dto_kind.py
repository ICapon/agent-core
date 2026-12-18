from enum import StrEnum


class DocumentJobDtoKind(StrEnum):
    DOCUMENT_OTHER = "document_other"
    FINANCE_DOCUMENT = "finance_document"
    REPORT = "report"

    def __str__(self) -> str:
        return str(self.value)
