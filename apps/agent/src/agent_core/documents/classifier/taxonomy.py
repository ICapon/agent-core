"""Taxonomia de documentos (contrato seccion 5.1): categorias, campos esperados y accion sugerida por defecto.

La accion es solo una sugerencia que viaja en `extracted_meta`; nada se ejecuta solo (crear un movimiento es F7,
siempre via propuestas con confirmacion humana).
"""

from dataclasses import dataclass
from typing import get_args

from agent_core.documents.types import SENSITIVE_CATEGORIES, DocumentCategory, QualityWarning, SuggestedAction

CATEGORIES: tuple[str, ...] = get_args(DocumentCategory)

# Avisos que fuerzan `needs_review` (contrato 5.3). El resto (`truncated`, `partial_content`, `missing_period`) es informativo.
FORCE_REVIEW_WARNINGS: frozenset[str] = frozenset(
    {"low_ocr_quality", "illegible_amount", "multiple_documents", "possible_injection"}
)
INFORMATIVE_WARNINGS: frozenset[str] = frozenset(set(get_args(QualityWarning)) - FORCE_REVIEW_WARNINGS)

# Categorias para las que `propose_finance_entry` tiene sentido (y solo si hay monto).
FINANCE_ENTRY_CATEGORIES: frozenset[str] = frozenset({"expense_receipt", "supplier_invoice"})


@dataclass(frozen=True)
class CategorySpec:
    category: str
    description: str  # lo que se le explica al LLM (espanol)
    extractable: str  # campos que puede extraer
    default_action: SuggestedAction
    sensitive: bool = False


_SPECS: tuple[CategorySpec, ...] = (
    CategorySpec(
        "expense_receipt",
        "Ticket o recibo de un gasto puntual (compra, consumo, gasolina, insumos pagados en el momento).",
        "vendor, amount (total), currency, fecha en period_from=period_to, fields.items",
        "propose_finance_entry",
    ),
    CategorySpec(
        "supplier_invoice",
        "Factura de un proveedor (folio fiscal, RFC, subtotal e IVA, a veces fecha de vencimiento).",
        "vendor, amount (total), currency, fields.folio, fields.tax_total, fields.due_date",
        "propose_finance_entry",
    ),
    CategorySpec(
        "sales_report",
        "Reporte de ventas (de una plataforma como Uber Eats, Rappi, DiDi Food, o del punto de venta).",
        "period_from/period_to, fields.platform, fields.total_sales",
        "index_only",
    ),
    CategorySpec(
        "bank_statement",
        "Estado de cuenta bancario o movimientos de una cuenta/tarjeta.",
        "vendor (banco), period_from/period_to, fields.opening_balance, fields.closing_balance",
        "index_only",
        sensitive=True,
    ),
    CategorySpec(
        "payroll",
        "Nomina, recibo de sueldo o listado de pagos a empleados.",
        "period_from/period_to, amount (total)",
        "index_only",
        sensitive=True,
    ),
    CategorySpec(
        "tax_document",
        "Documento fiscal o de impuestos (declaracion, acuse del SAT, constancia, opinion de cumplimiento).",
        "doc_type (tipo), period_from/period_to, amount (total)",
        "index_only",
    ),
    CategorySpec(
        "inventory_sheet",
        "Hoja o listado de inventario / existencias / mermas.",
        "period_from/period_to, fields.sheets, fields.headers",
        "index_only",
    ),
    CategorySpec(
        "contract",
        "Contrato o convenio (arrendamiento, servicios, proveedor, laboral).",
        "fields.parties, period_from/period_to (vigencia)",
        "index_only",
    ),
    CategorySpec(
        "menu_or_price_list",
        "Menu, carta o lista de precios.",
        "vendor (restaurante), period_from/period_to (vigencia)",
        "index_only",
    ),
    CategorySpec(
        "other",
        "Cualquier otro documento que no encaje claramente en las categorias anteriores.",
        "title, fields.summary",
        "manual_review",
    ),
)

TAXONOMY: dict[str, CategorySpec] = {s.category: s for s in _SPECS}

assert tuple(TAXONOMY) == CATEGORIES, "la taxonomia debe cubrir exactamente DocumentCategory"
assert {c for c, s in TAXONOMY.items() if s.sensitive} == set(SENSITIVE_CATEGORIES)


def default_action(category: str) -> SuggestedAction:
    return TAXONOMY[category].default_action


def describe_taxonomy() -> str:
    """Bloque de texto para el system prompt."""
    return "\n".join(f"- {s.category}: {s.description} Campos: {s.extractable}." for s in _SPECS)
