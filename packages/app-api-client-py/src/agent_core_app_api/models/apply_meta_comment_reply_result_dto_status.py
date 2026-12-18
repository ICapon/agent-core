from enum import StrEnum


class ApplyMetaCommentReplyResultDtoStatus(StrEnum):
    APPLIED = "applied"
    ERROR = "error"
    UNSUPPORTED = "unsupported"

    def __str__(self) -> str:
        return str(self.value)
