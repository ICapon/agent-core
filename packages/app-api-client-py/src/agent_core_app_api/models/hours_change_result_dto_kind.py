from enum import StrEnum


class HoursChangeResultDtoKind(StrEnum):
    CLOSURE = "closure"
    HOLIDAY_HOURS = "holiday_hours"

    def __str__(self) -> str:
        return str(self.value)
