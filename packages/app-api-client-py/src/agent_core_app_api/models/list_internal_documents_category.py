from enum import StrEnum


class ListInternalDocumentsCategory(StrEnum):
    BANK_STATEMENT = "bank_statement"
    CONTRACT = "contract"
    EXPENSE_RECEIPT = "expense_receipt"
    INVENTORY_SHEET = "inventory_sheet"
    MENU_OR_PRICE_LIST = "menu_or_price_list"
    OTHER = "other"
    PAYROLL = "payroll"
    SALES_REPORT = "sales_report"
    SUPPLIER_INVOICE = "supplier_invoice"
    TAX_DOCUMENT = "tax_document"

    def __str__(self) -> str:
        return str(self.value)
