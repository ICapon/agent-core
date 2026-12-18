from enum import StrEnum


class OrgType(StrEnum):
    AGENCY = "agency"
    RESTAURANT = "restaurant"

    def __str__(self) -> str:
        return str(self.value)
