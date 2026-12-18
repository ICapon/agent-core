from enum import StrEnum


class CreateCounterpartyDtoType(StrEnum):
    EMPLOYEE = "employee"
    OTHER = "other"
    PLATFORM = "platform"
    SUPPLIER = "supplier"

    def __str__(self) -> str:
        return str(self.value)
