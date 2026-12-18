from enum import StrEnum


class CounterpartyDtoType(StrEnum):
    EMPLOYEE = "employee"
    OTHER = "other"
    PLATFORM = "platform"
    SUPPLIER = "supplier"

    def __str__(self) -> str:
        return str(self.value)
