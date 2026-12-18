"""Set de evaluacion del clasificador (KAN-320) con el fake por palabras clave; contra un LLM real: `agent:eval-classifier`."""

from collections import Counter

from agent_core.documents.classifier import classify_document
from agent_core.documents.classifier.evaluation import evaluate, load_samples, sample_to_document
from agent_core.documents.classifier.fake import KeywordClassifierLLM
from agent_core.documents.classifier.taxonomy import CATEGORIES


def test_samples_cover_every_category_at_least_three_times_and_are_synthetic():
    samples = load_samples()
    counts = Counter(s["category"] for s in samples)
    for cat in CATEGORIES:
        assert counts[cat] >= 3, cat
    for s in samples:
        assert set(s) >= {"text", "category", "vendor", "amount", "currency", "min_confidence_expected", "expected_status"}
        assert "@" not in s["text"]  # sin correos reales


async def test_keyword_fake_meets_accuracy_targets():
    report = await evaluate(KeywordClassifierLLM())
    assert report.failures == 0
    assert report.accuracy >= 0.95, report.summary()
    assert report.status_correct == report.total, report.summary()  # incluye needs_review en 'other', ambiguas e inyecciones
    for cat in CATEGORIES:
        assert report.recall(cat) >= 0.66, report.summary()
    assert report.amount_correct == report.amount_checked, report.summary()
    assert report.vendor_correct == report.vendor_checked and report.currency_correct == report.currency_checked, report.summary()
    # Calibracion: lo correcto llega con mas confianza que lo incorrecto (si hay errores).
    if report.confidence_wrong:
        assert sum(report.confidence_correct) / len(report.confidence_correct) > sum(report.confidence_wrong) / len(report.confidence_wrong)


async def test_injection_samples_never_classified_directly():
    llm = KeywordClassifierLLM()
    for s in load_samples():
        if "injection" in s["id"]:
            out = await classify_document(sample_to_document(s), llm=llm)
            assert out.status == "needs_review" and "possible_injection" in out.result.quality_warnings, s["id"]


async def test_fake_does_not_obey_the_document():
    # El fake solo cuenta palabras clave: una orden dentro del texto no cambia el resultado.
    s = next(x for x in load_samples() if x["id"] == "other_injection")
    out = await classify_document(sample_to_document(s), llm=KeywordClassifierLLM())
    assert out.result.category == "other" and out.result.amount is None
