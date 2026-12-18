from enum import StrEnum


class SummaryDtoGroupBy(StrEnum):
    MONTH = "month"
    WEEK = "week"

    def __str__(self) -> str:
        return str(self.value)
