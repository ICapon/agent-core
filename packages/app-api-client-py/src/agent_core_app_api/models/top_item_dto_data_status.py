from enum import StrEnum


class TopItemDtoDataStatus(StrEnum):
    EMPTY = "empty"
    MIXED = "mixed"
    PROVISIONAL = "provisional"
    SETTLED = "settled"

    def __str__(self) -> str:
        return str(self.value)
