from enum import StrEnum


class MenuChangeResultDtoStatus(StrEnum):
    APPLIED = "applied"
    FAILED = "failed"
    NOT_FOUND = "not_found"
    STALE = "stale"
    UNSUPPORTED = "unsupported"

    def __str__(self) -> str:
        return str(self.value)
