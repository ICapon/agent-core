from enum import StrEnum


class ListInternalFinanceEntriesSource(StrEnum):
    CHAT = "chat"
    IMPORT = "import"
    MANUAL = "manual"
    UBER_EATS = "uber_eats"

    def __str__(self) -> str:
        return str(self.value)
