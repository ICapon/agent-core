from enum import StrEnum


class GetRestaurantSalesSummaryGranularity(StrEnum):
    DAY = "day"
    MONTH = "month"
    WEEK = "week"

    def __str__(self) -> str:
        return str(self.value)
