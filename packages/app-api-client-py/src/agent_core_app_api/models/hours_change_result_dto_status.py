from enum import StrEnum


class HoursChangeResultDtoStatus(StrEnum):
    APPLIED = "applied"
    FAILED = "failed"
    NOT_FOUND = "not_found"
    UNSUPPORTED = "unsupported"

    def __str__(self) -> str:
        return str(self.value)
