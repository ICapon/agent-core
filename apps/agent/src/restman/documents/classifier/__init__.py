"""Evaluador/clasificador de documentos (KAN-320, contrato seccion 5).

`classify_document` recibe el `ExtractedDocument` y un LLM SIN tools; devuelve un `ClassificationOutcome` con la
regla de umbral (D8): `needs_review` si confianza < umbral, categoria `other` o algun aviso que fuerza revision.
Nunca se auto-confirma: `confirmed` lo pone solo un humano desde la API publica.
"""

import json
import re
from typing import Any, Literal

import structlog
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage

from agent_core.core.config import get_settings
from agent_core.documents.classifier.prompt import (
    CLASSIFIER_PROMPT_VERSION,
    CLASSIFIER_RETRY_SUFFIX,
    CLASSIFIER_SYSTEM,
    ClassificationHints,
    build_user_message,
    detect_injection,
    prepare_input,
)
from agent_core.documents.classifier.taxonomy import (
    FINANCE_ENTRY_CATEGORIES,
    FORCE_REVIEW_WARNINGS,
    default_action,
)
from agent_core.documents.types import ClassificationOutcome, ClassificationResult, ExtractedDocument

log = structlog.get_logger()

__all__ = [
    "CLASSIFIER_PROMPT_VERSION",
    "ClassificationFailed",
    "ClassificationHints",
    "LLMUnavailableError",
    "classify_document",
    "finalize_result",
]

_MAX_FIELDS_JSON_CHARS = 8000
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


class ClassificationFailed(Exception):
    """La salida del LLM no se pudo validar tras el reintento. `error_code` de la API: classification_failed."""

    code = "classification_failed"


class LLMUnavailableError(ClassificationFailed):
    """El LLM no respondio (red, cuota, proveedor caido). `error_code` de la API: llm_unavailable."""

    code = "llm_unavailable"


def _model_name(llm: Any) -> str:
    for attr in ("model_name", "model"):
        value = getattr(llm, attr, None)
        if isinstance(value, str) and value:
            return value
    return str(getattr(llm, "_llm_type", type(llm).__name__))


def _structured_runnable(llm: BaseChatModel) -> Any:
    """`with_structured_output` por proveedor.

    OpenAI usa por defecto el modo estricto (`json_schema`), que rechaza con 400 el campo libre `fields: dict[str, Any]`
    (exige `additionalProperties: false` y todos los campos requeridos). Con `function_calling` el esquema se envia sin
    modo estricto y la salida se valida igualmente con pydantic. Anthropic y el fake no cambian.
    """
    kwargs: dict[str, Any] = {}
    if type(llm).__name__ == "ChatOpenAI":
        kwargs["method"] = "function_calling"
    return llm.with_structured_output(ClassificationResult, **kwargs).with_config({"tags": ["nostream"]})


async def _invoke_structured(llm: BaseChatModel, messages: list[BaseMessage]) -> ClassificationResult:
    """`with_structured_output` con 1 reintento ante salida invalida (el reintento recuerda la estructura)."""
    runnable = _structured_runnable(llm)
    last_error: Exception | None = None
    for attempt in range(2):
        msgs = messages
        if attempt:
            msgs = [*messages[:-1], HumanMessage(str(messages[-1].content) + CLASSIFIER_RETRY_SUFFIX)]
        try:
            raw = await runnable.ainvoke(msgs)
            if isinstance(raw, dict):
                raw = ClassificationResult.model_validate(raw)
            if not isinstance(raw, ClassificationResult):
                raise ValueError("salida estructurada vacia o de tipo inesperado")  # noqa: TRY004
            return raw
        except ValueError as exc:  # incluye pydantic.ValidationError y OutputParserException
            last_error = exc
            log.warning("classifier_invalid_output", attempt=attempt + 1, error=type(exc).__name__)
        except Exception as exc:
            raise LLMUnavailableError(f"LLM no disponible: {type(exc).__name__}") from exc
    raise ClassificationFailed(f"Salida del clasificador invalida: {type(last_error).__name__}")


def _clean_fields(fields: dict[str, Any]) -> dict[str, Any]:
    try:
        if len(json.dumps(fields, default=str)) > _MAX_FIELDS_JSON_CHARS:
            return {}
    except (TypeError, ValueError):
        return {}
    return fields


def finalize_result(
    result: ClassificationResult,
    *,
    doc: ExtractedDocument,
    min_confidence: float,
    injection_detected: bool,
    trimmed: bool,
) -> tuple[ClassificationResult, Literal["classified", "needs_review"]]:
    """Reglas en codigo (no en prompt): normalizacion, avisos, accion sugerida y estado. Devuelve (resultado, status)."""
    warnings: list[str] = list(dict.fromkeys(result.quality_warnings))
    updates: dict[str, Any] = {}
    confidence = result.confidence

    def warn(code: str) -> None:
        if code not in warnings:
            warnings.append(code)

    # Periodo incoherente -> se descarta y se baja la confianza por debajo del umbral.
    period_from, period_to = result.period_from, result.period_to
    if period_from and period_to and period_to < period_from:
        period_from = period_to = None
        warn("missing_period")
        confidence = min(confidence, min_confidence - 0.01)
    elif result.category == "expense_receipt" and period_from and not period_to:
        period_to = period_from  # un ticket es de un solo dia
    updates.update(period_from=period_from, period_to=period_to)

    currency = result.currency
    if currency is not None and not _CURRENCY_RE.match(currency):
        currency = None
        confidence = min(confidence, min_confidence - 0.01)
    updates["currency"] = currency

    if injection_detected or detect_injection(_injection_probe(doc)):
        warn("possible_injection")
    if doc.truncated or trimmed:
        warn("truncated")

    # La accion sugerida se acota en codigo: solo tickets/facturas con monto pueden proponer un movimiento.
    action = result.suggested_action
    if result.category == "other":
        action = "manual_review"
    elif action == "propose_finance_entry":
        if result.category not in FINANCE_ENTRY_CATEGORIES:
            action = default_action(result.category)
        elif result.amount is None:
            action = "manual_review"
    updates["suggested_action"] = action

    updates["reasons"] = [r[:200] for r in result.reasons[:5]]
    updates["fields"] = _clean_fields(result.fields)
    updates["quality_warnings"] = warnings
    updates["confidence"] = round(confidence, 3)

    final = result.model_copy(update=updates)
    review = (
        final.confidence < min_confidence
        or final.category == "other"
        or any(w in FORCE_REVIEW_WARNINGS for w in final.quality_warnings)
    )
    return final, "needs_review" if review else "classified"


def _injection_probe(doc: ExtractedDocument) -> str:
    return "\n".join(s.text for s in doc.sections)


async def classify_document(
    doc: ExtractedDocument,
    *,
    llm: BaseChatModel,
    filename: str | None = None,
    hints: ClassificationHints | None = None,
    min_confidence: float | None = None,
    max_input_chars: int = 24_000,
) -> ClassificationOutcome:
    """Clasifica un documento ya extraido. Lanza `ClassificationFailed` / `LLMUnavailableError` (ambos retryable)."""
    threshold = get_settings().documents_classify_min_confidence if min_confidence is None else min_confidence
    prepared = prepare_input(doc, max_input_chars)
    user = build_user_message(prepared, filename=filename, hints=hints, doc=doc)
    result = await _invoke_structured(llm, [SystemMessage(CLASSIFIER_SYSTEM), HumanMessage(user)])
    final, status = finalize_result(
        result,
        doc=doc,
        min_confidence=threshold,
        injection_detected=detect_injection(prepared.raw) or (filename is not None and detect_injection(filename)),
        trimmed=prepared.trimmed,
    )
    log.info(
        "document_classified",
        category=final.category,
        status=status,
        confidence=final.confidence,
        sections=len(doc.sections),
        warnings=final.quality_warnings,
        prompt_version=CLASSIFIER_PROMPT_VERSION,
    )
    return ClassificationOutcome(
        result=final, status=status, model=_model_name(llm), prompt_version=CLASSIFIER_PROMPT_VERSION
    )

