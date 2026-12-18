from enum import StrEnum


class ApplyMetaPostResultDtoStatus(StrEnum):
    APPLIED = "applied"
    ERROR = "error"
    UNSUPPORTED = "unsupported"

    def __str__(self) -> str:
        return str(self.value)
