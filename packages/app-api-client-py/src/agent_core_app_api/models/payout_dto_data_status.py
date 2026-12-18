from enum import StrEnum


class PayoutDtoDataStatus(StrEnum):
    SETTLED = "settled"

    def __str__(self) -> str:
        return str(self.value)
