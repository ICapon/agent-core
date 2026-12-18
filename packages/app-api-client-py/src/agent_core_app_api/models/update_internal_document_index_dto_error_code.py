from enum import StrEnum


class UpdateInternalDocumentIndexDtoErrorCode(StrEnum):
    CLASSIFICATION_FAILED = "classification_failed"
    CORRUPT_FILE = "corrupt_file"
    EXTRACTION_FAILED = "extraction_failed"
    INDEXING_FAILED = "indexing_failed"
    LLM_UNAVAILABLE = "llm_unavailable"
    MAX_ATTEMPTS = "max_attempts"
    NEEDS_OCR = "needs_ocr"
    QUOTA_EXCEEDED = "quota_exceeded"
    TIMEOUT = "timeout"
    TOO_LARGE = "too_large"
    UNSUPPORTED_FORMAT = "unsupported_format"

    def __str__(self) -> str:
        return str(self.value)
