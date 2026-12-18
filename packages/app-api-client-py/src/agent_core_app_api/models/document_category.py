from enum import StrEnum


class DocumentCategory(StrEnum):
    BANK_STATEMENT = "bank_statement"
    CONTRACT = "contract"
    EXPENSE_RECEIPT = "expense_receipt"
    OTHER = "other"
    PAYROLL = "payroll"
    SUPPLIER_INVOICE = "supplier_invoice"
    TAX_DOCUMENT = "tax_document"

    def __str__(self) -> str:
        return str(self.value)
