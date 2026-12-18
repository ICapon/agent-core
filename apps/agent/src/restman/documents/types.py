"""Tipos compartidos del pipeline de documentos (contrato Ola 0, secciones 4.1, 5.2 y 6.2).

No editar: un cambio es una enmienda del contrato (docs/documents-contract.md, 8.5).
"""
import uuid
from datetime import date
from decimal import Decimal
from typing import Any, Literal, Protocol

from pydantic import BaseModel, Field


class ExtractedSection(BaseModel):
    """Una página, hoja o bloque del documento. `index` es 0-based y estable."""

    index: int = Field(ge=0)
    kind: Literal["page", "sheet", "section", "image"]
    label: str = Field(max_length=200)               # "Página 3", nombre de la hoja, "Sección 1", "Imagen"
    page: int | None = Field(default=None, ge=1)     # 1-based; solo PDF
    sheet: str | None = Field(default=None, max_length=200)
    text: str                                         # texto plano de la sección (para hojas: texto de celdas por fila)
    markdown: str | None = None                       # tablas en markdown (hojas/tablas de docx/pdf); si existe, el chunker lo prefiere
    headers: list[str] = Field(default_factory=list)  # cabeceras detectadas (hojas)
    row_count: int | None = None                      # filas LEÍDAS (hojas)
    total_rows: int | None = None                     # filas totales declaradas (puede ser > row_count)
    truncated: bool = False
    ocr_used: bool = False


class ExtractedDocument(BaseModel):
    mime: str
    sections: list[ExtractedSection]
    metadata: dict[str, Any] = Field(default_factory=dict)   # title, author, created, page_count, sheet_count, language_hint…
    warnings: list[str] = Field(default_factory=list)        # códigos: "pages_truncated", "rows_truncated", "sheets_truncated", "chars_truncated", "ocr_partial", "empty_sections"
    truncated: bool = False
    ocr_used: bool = False
    char_count: int = 0

    def full_text(self) -> str:                               # concatena secciones con encabezado "## {label}"
        return "\n\n".join(f"## {s.label}\n{s.text}" for s in self.sections)


class ExtractionError(Exception):
    """Base; `code` es un `DocumentErrorCode` de la API."""

    code: str = "extraction_failed"


class UnsupportedFormat(ExtractionError):
    code = "unsupported_format"


class CorruptFile(ExtractionError):          # incluye PDF cifrado/con contraseña y OOXML ilegible
    code = "corrupt_file"


class TooLarge(ExtractionError):             # tamaño o descomprimido por encima del límite duro
    code = "too_large"


class NeedsOcr(ExtractionError):             # PDF/imagen sin texto y no hay `VisionOcr`
    code = "needs_ocr"


class VisionOcr(Protocol):
    """Transcripción con visión (Claude). La implementa D (`documents/vision.py`); B solo la invoca."""

    async def transcribe(self, image: bytes, mime: str, *, hint: str | None = None) -> str: ...


DocumentCategory = Literal[
    "expense_receipt", "supplier_invoice", "sales_report", "bank_statement", "payroll",
    "tax_document", "inventory_sheet", "contract", "menu_or_price_list", "other",
]
SuggestedAction = Literal["index_only", "propose_finance_entry", "manual_review"]
QualityWarning = Literal[
    "low_ocr_quality", "illegible_amount", "multiple_documents", "possible_injection",   # fuerzan needs_review
    "truncated", "partial_content", "missing_period",                                    # informativos
]
SENSITIVE_CATEGORIES: frozenset[str] = frozenset({"bank_statement", "payroll"})


class ClassificationResult(BaseModel):
    """Salida estructurada del LLM (`llm.with_structured_output(ClassificationResult)`). Sin campos que el modelo no deba decidir."""

    category: DocumentCategory
    doc_type: str | None = Field(default=None, max_length=80)
    title: str | None = Field(default=None, max_length=200)
    period_from: date | None = None
    period_to: date | None = None
    vendor: str | None = Field(default=None, max_length=200)
    amount: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    language: str | None = Field(default=None, pattern=r"^[a-z]{2}$")
    confidence: float = Field(ge=0.0, le=1.0)
    reasons: list[str] = Field(default_factory=list, max_length=5)        # cada una ≤ 200 caracteres
    suggested_action: SuggestedAction
    quality_warnings: list[QualityWarning] = Field(default_factory=list)
    fields: dict[str, Any] = Field(default_factory=dict)                  # campos específicos de la categoría (folio, tax_total, due_date, items…)


class ClassificationOutcome(BaseModel):
    result: ClassificationResult
    status: Literal["classified", "needs_review"]
    model: str
    prompt_version: str


class Chunk(BaseModel):
    chunk_index: int
    section_index: int
    page: int | None = None
    sheet: str | None = None
    text: str
    token_count: int


class ChunkHit(BaseModel):
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    title: str | None
    category: str | None
    page: int | None
    sheet: str | None
    text: str
    score: float                    # 1 - distancia coseno
    period_from: date | None
    period_to: date | None
    restaurant_id: uuid.UUID | None


class DocumentIndexMeta(BaseModel):          # metadatos desnormalizados que viajan con el documento
    document_id: uuid.UUID
    tenant_id: uuid.UUID
    restaurant_id: uuid.UUID | None = None
    category: str | None = None
    period_from: date | None = None
    period_to: date | None = None
    title: str | None = None
    source_sha256: str | None = None
