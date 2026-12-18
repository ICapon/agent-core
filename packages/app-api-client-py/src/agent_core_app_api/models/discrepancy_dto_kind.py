from enum import StrEnum


class DiscrepancyDtoKind(StrEnum):
    PAYOUT_VS_DETAILS = "payout_vs_details"
    WEBHOOK_VS_REPORT = "webhook_vs_report"

    def __str__(self) -> str:
        return str(self.value)
