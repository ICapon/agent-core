"""Evaluacion del clasificador contra el set de muestras sinteticas (`tests/fixtures/documents/classifier_samples`).

Mide precision/recall por categoria, exactitud del estado (`classified`/`needs_review`), exactitud de campos
(vendor, monto, moneda) y calibracion (confianza media de aciertos vs errores). Se usa en CI con el fake por palabras
clave y, opcionalmente, con un LLM real: `pnpm nx run agent:eval-classifier` (ver `scripts/eval_classifier.py`).
"""

import json
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from langchain_core.language_models import BaseChatModel

from agent_core.documents.classifier import ClassificationFailed, classify_document
from agent_core.documents.types import ExtractedDocument, ExtractedSection

SAMPLES_DIR = Path(__file__).resolve().parents[4] / "tests" / "fixtures" / "documents" / "classifier_samples"


def load_samples(directory: Path | None = None) -> list[dict[str, Any]]:
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted((directory or SAMPLES_DIR).glob("*.json"))]


def sample_to_document(sample: dict[str, Any]) -> ExtractedDocument:
    text = sample["text"]
    return ExtractedDocument(
        mime="text/plain",
        sections=[ExtractedSection(index=0, kind="section", label="Sección 1", text=text)],
        char_count=len(text),
    )


@dataclass
class EvalReport:
    total: int = 0
    failures: int = 0  # ClassificationFailed
    category_correct: int = 0
    status_correct: int = 0
    vendor_checked: int = 0
    vendor_correct: int = 0
    amount_checked: int = 0
    amount_correct: int = 0
    currency_checked: int = 0
    currency_correct: int = 0
    per_category: dict[str, dict[str, int]] = field(default_factory=lambda: defaultdict(lambda: Counter()))
    confidence_correct: list[float] = field(default_factory=list)
    confidence_wrong: list[float] = field(default_factory=list)
    mistakes: list[str] = field(default_factory=list)

    @property
    def accuracy(self) -> float:
        return self.category_correct / self.total if self.total else 0.0

    def precision(self, category: str) -> float:
        c = self.per_category[category]
        predicted = c["tp"] + c["fp"]
        return c["tp"] / predicted if predicted else 1.0

    def recall(self, category: str) -> float:
        c = self.per_category[category]
        actual = c["tp"] + c["fn"]
        return c["tp"] / actual if actual else 1.0

    def summary(self) -> str:
        def mean(xs: list[float]) -> float:
            return sum(xs) / len(xs) if xs else float("nan")

        lines = [
            (
                f"muestras={self.total} fallos_llm={self.failures} exactitud_categoria={self.accuracy:.3f} "
                f"exactitud_estado={self.status_correct / max(self.total, 1):.3f}"
            ),
            (
                f"vendor={self.vendor_correct}/{self.vendor_checked} monto={self.amount_correct}/{self.amount_checked} "
                f"moneda={self.currency_correct}/{self.currency_checked}"
            ),
            f"calibracion: confianza media aciertos={mean(self.confidence_correct):.3f} errores={mean(self.confidence_wrong):.3f}",
            "categoria: precision / recall",
        ]
        for cat in sorted(self.per_category):
            lines.append(f"  {cat:20s} {self.precision(cat):.2f} / {self.recall(cat):.2f}")
        lines.extend(f"  ERROR {m}" for m in self.mistakes)
        return "\n".join(lines)


async def evaluate(
    llm: BaseChatModel, samples: list[dict[str, Any]] | None = None, *, min_confidence: float = 0.85
) -> EvalReport:
    report = EvalReport()
    for sample in samples if samples is not None else load_samples():
        report.total += 1
        expected = sample["category"]
        try:
            outcome = await classify_document(sample_to_document(sample), llm=llm, min_confidence=min_confidence)
        except ClassificationFailed:
            report.failures += 1
            report.per_category[expected]["fn"] += 1
            report.mistakes.append(f"{sample['id']}: ClassificationFailed")
            continue
        r = outcome.result
        ok = r.category == expected
        if ok:
            report.category_correct += 1
            report.per_category[expected]["tp"] += 1
            report.confidence_correct.append(r.confidence)
        else:
            report.per_category[expected]["fn"] += 1
            report.per_category[r.category]["fp"] += 1
            report.confidence_wrong.append(r.confidence)
            report.mistakes.append(f"{sample['id']}: esperado={expected} obtenido={r.category} conf={r.confidence}")
        if outcome.status == sample["expected_status"]:
            report.status_correct += 1
        else:
            report.mistakes.append(f"{sample['id']}: estado esperado={sample['expected_status']} obtenido={outcome.status}")
        if sample.get("vendor"):
            report.vendor_checked += 1
            report.vendor_correct += int((r.vendor or "").lower() == sample["vendor"].lower())
        if sample.get("amount"):
            report.amount_checked += 1
            report.amount_correct += int(r.amount is not None and f"{r.amount:.2f}" == sample["amount"])
        if sample.get("currency"):
            report.currency_checked += 1
            report.currency_correct += int(r.currency == sample["currency"])
    return report
