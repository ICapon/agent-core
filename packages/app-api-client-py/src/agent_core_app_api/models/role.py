from enum import StrEnum


class Role(StrEnum):
    ADMIN = "admin"
    APPROVER = "approver"
    OWNER = "owner"
    PROPOSER = "proposer"
    VIEWER = "viewer"

    def __str__(self) -> str:
        return str(self.value)
