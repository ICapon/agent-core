from enum import StrEnum


class DraftDtoStatus(StrEnum):
    CONFIRMED = "confirmed"
    DISCARDED = "discarded"
    PROPOSED = "proposed"

    def __str__(self) -> str:
        return str(self.value)
