from enum import StrEnum


class GetInternalFinanceSummaryGroupBy(StrEnum):
    MONTH = "month"
    WEEK = "week"

    def __str__(self) -> str:
        return str(self.value)
