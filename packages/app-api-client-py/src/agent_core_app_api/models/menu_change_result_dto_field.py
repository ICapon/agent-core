from enum import StrEnum


class MenuChangeResultDtoField(StrEnum):
    AVAILABILITY = "availability"
    PRICE = "price"

    def __str__(self) -> str:
        return str(self.value)
