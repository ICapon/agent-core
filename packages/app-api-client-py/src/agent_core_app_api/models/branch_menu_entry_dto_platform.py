from enum import StrEnum


class BranchMenuEntryDtoPlatform(StrEnum):
    DIDI_FOOD = "didi_food"
    RAPPI = "rappi"
    UBER_EATS = "uber_eats"

    def __str__(self) -> str:
        return str(self.value)
