"""Mide el clasificador de documentos contra el set sintetico (KAN-320).

    uv run python scripts/eval_classifier.py                   # fake por palabras clave (sin red)
    uv run python scripts/eval_classifier.py --provider real   # LLM real configurado (AGENT_CORE_LLM_PROVIDER/API key)

Opcional y fuera de CI: con `--provider real` hace llamadas de pago (una por muestra). Sale con codigo 1 si la
exactitud de categoria queda por debajo de `--min-accuracy` (defecto 0.9).
"""

import argparse
import asyncio
import sys

from agent_core.core.config import get_settings
from agent_core.documents.classifier.evaluation import evaluate, load_samples


def _build_llm(provider: str):
    if provider == "fake":
        from agent_core.documents.classifier.fake import KeywordClassifierLLM

        return KeywordClassifierLLM()
    from agent_core.documents.vision import llm_for_model

    s = get_settings()
    if s.llm_provider == "fake":
        sys.exit("--provider real requiere AGENT_CORE_LLM_PROVIDER=anthropic|openai (y su API key)")
    return llm_for_model(s.documents_classifier_model)


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--provider", choices=["fake", "real"], default="fake")
    ap.add_argument("--min-accuracy", type=float, default=0.9)
    ap.add_argument("--min-confidence", type=float, default=None)
    args = ap.parse_args()
    threshold = get_settings().documents_classify_min_confidence if args.min_confidence is None else args.min_confidence
    report = await evaluate(_build_llm(args.provider), load_samples(), min_confidence=threshold)
    print(report.summary())
    return 0 if report.accuracy >= args.min_accuracy else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
