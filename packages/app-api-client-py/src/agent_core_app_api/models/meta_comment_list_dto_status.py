from enum import StrEnum


class MetaCommentListDtoStatus(StrEnum):
    ERROR = "error"
    OK = "ok"
    UNSUPPORTED = "unsupported"

    def __str__(self) -> str:
        return str(self.value)
