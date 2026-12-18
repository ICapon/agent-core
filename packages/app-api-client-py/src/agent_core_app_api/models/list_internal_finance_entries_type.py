from enum import StrEnum


class ListInternalFinanceEntriesType(StrEnum):
    EXPENSE = "expense"
    INCOME = "income"

    def __str__(self) -> str:
        return str(self.value)
