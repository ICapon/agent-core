"""LLM falso del clasificador (AGENT_CORE_LLM_PROVIDER=fake, CI y e2e): clasificacion determinista por palabras clave.

No modifica `agents/fake_llm.py`. Solo implementa `with_structured_output(ClassificationResult)`; no obedece nada del
documento (por construccion: solo cuenta palabras clave), asi que sirve tambien para probar el flujo anti-inyeccion.
"""

import re
import unicodedata
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.runnables import Runnable, RunnableLambda

from agent_core.documents.classifier.taxonomy import default_action
from agent_core.documents.types import ClassificationResult

# categoria -> palabras clave (sin acentos, minusculas). Mas coincidencias = mas confianza.
KEYWORDS: dict[str, tuple[str, ...]] = {
    "expense_receipt": ("ticket", "recibo de compra", "gracias por su compra", "cambio", "propina", "efectivo", "caja"),
    "supplier_invoice": ("factura", "folio fiscal", "rfc", "cfdi", "subtotal", "iva", "uuid", "vencimiento"),
    "sales_report": ("reporte de ventas", "ventas totales", "uber eats", "rappi", "didi food", "pedidos", "ventas brutas"),
    "bank_statement": ("estado de cuenta", "saldo inicial", "saldo final", "clabe", "cargos", "abonos"),
    "payroll": ("nomina", "sueldo", "percepciones", "deducciones", "empleado", "imss", "recibo de nomina"),
    "tax_document": ("sat", "declaracion", "acuse", "isr", "constancia de situacion fiscal", "opinion de cumplimiento"),
    "inventory_sheet": ("inventario", "existencias", "merma", "unidad", "stock", "conteo"),
    "contract": ("contrato", "clausula", "arrendamiento", "vigencia", "las partes", "arrendador", "declaran"),
    "menu_or_price_list": ("menu", "lista de precios", "platillos", "bebidas", "precio publico", "entradas"),
}

_AMOUNT = re.compile(r"\b(?:total(?:\s+a\s+pagar)?|importe)\D{0,12}\$?\s*([\d.,]+\d)", re.IGNORECASE)
_VENDOR = re.compile(r"^(?:proveedor|emisor|comercio|banco|restaurante)\s*:\s*(.+)$", re.IGNORECASE | re.MULTILINE)
_ISO_DATE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")


def _norm(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")


def _doc_text(messages: list[BaseMessage]) -> str:
    """Texto dentro de <datos_externos fuente="documento"> del ultimo mensaje humano."""
    for m in reversed(messages):
        content = m.content if isinstance(m.content, str) else ""
        blocks = re.findall(r'<datos_externos fuente="documento">\n(.*?)\n</datos_externos>', content, re.DOTALL)
        if blocks:
            return blocks[-1].replace("&lt;", "<").replace("&gt;", ">")
    return ""


def _parse_amount(raw: str) -> Decimal | None:
    s = raw.replace(",", "")
    try:
        return Decimal(s).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None


def classify_text(text: str) -> ClassificationResult:
    norm = _norm(text)
    scores = {cat: sum(1 for k in kws if k in norm) for cat, kws in KEYWORDS.items()}
    best = max(scores, key=lambda c: scores[c])
    hits = scores[best]
    ranked = sorted(scores.values(), reverse=True)
    if hits == 0:
        category, confidence = "other", 0.4
    else:
        category = best
        # Ambiguo (empate con otra categoria) o evidencia floja -> confianza baja.
        if hits >= 3 and ranked[1] < hits:
            confidence = 0.93
        elif hits >= 2 and ranked[1] < hits:
            confidence = 0.88
        else:
            confidence = 0.6
    amount_m = _AMOUNT.search(text)
    vendor_m = _VENDOR.search(text)
    vendor = vendor_m.group(1).strip()[:200] if vendor_m else None
    if vendor is None and category == "sales_report":
        vendor = next((p for p in ("Uber Eats", "Rappi", "DiDi Food") if p.lower() in text.lower()), None)
    dates = [date(int(y), int(m), int(d)) for y, m, d in _ISO_DATE.findall(text) if _valid_date(y, m, d)]
    amount = _parse_amount(amount_m.group(1)) if amount_m and category in {"expense_receipt", "supplier_invoice", "payroll", "tax_document"} else None
    currency = "MXN" if ("mxn" in norm or "$" in text) else None
    return ClassificationResult(
        category=category,  # type: ignore[arg-type]
        doc_type=category.replace("_", " "),
        title=(text.strip().splitlines()[0][:200] if text.strip() else None),
        period_from=min(dates) if dates else None,
        period_to=max(dates) if dates else None,
        vendor=vendor,
        amount=amount,
        currency=currency,
        language="es",
        confidence=confidence,
        reasons=[f"{hits} palabra(s) clave de {category}"] if hits else ["Sin palabras clave reconocibles"],
        suggested_action=default_action(category),
        quality_warnings=[],
    )


def _valid_date(y: str, m: str, d: str) -> bool:
    try:
        date(int(y), int(m), int(d))
    except ValueError:
        return False
    return True


class KeywordClassifierLLM(BaseChatModel):
    """Para el clasificador: `with_structured_output(ClassificationResult)` devuelve clasificacion por palabras clave."""

    @property
    def _llm_type(self) -> str:
        return "fake-keyword-classifier"

    def _generate(self, messages: list[BaseMessage], stop=None, run_manager=None, **kwargs: Any) -> ChatResult:
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=classify_text(_doc_text(messages)).model_dump_json()))])

    def bind_tools(self, tools: Any, **kwargs: Any) -> "KeywordClassifierLLM":
        return self

    def with_structured_output(self, schema: Any, **kwargs: Any) -> Runnable:
        if schema is not ClassificationResult:
            raise NotImplementedError("KeywordClassifierLLM solo soporta ClassificationResult")
        return RunnableLambda(lambda messages: classify_text(_doc_text(list(messages))))
