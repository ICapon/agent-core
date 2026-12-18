"""Genera src/agent_core_app_api desde openapi/app-internal.json con openapi-python-client.

    uv run python scripts/generate.py           escribe
    uv run python scripts/generate.py --check   falla si el cliente versionado difiere (drift)
"""

import filecmp
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "openapi" / "app-internal.json"
TARGET = ROOT / "src" / "agent_core_app_api"


def generate(out: Path) -> None:
    cmd = [
        "openapi-python-client", "generate",
        "--path", str(SPEC),
        "--config", str(ROOT / "config.yml"),
        "--meta", "none",
        "--output-path", str(out),
        "--overwrite",
        "--fail-on-warning",
    ]  # fmt: skip
    subprocess.run(cmd, check=True, cwd=ROOT)


def differs(a: Path, b: Path) -> list[str]:
    cmp = filecmp.dircmp(a, b, ignore=["__pycache__", ".ruff_cache"])
    out = [f"solo en generado: {n}" for n in cmp.left_only] + [f"solo en versionado: {n}" for n in cmp.right_only]
    out += [f"difiere: {n}" for n in cmp.diff_files]
    for sub in cmp.common_dirs:
        out += [f"{sub}/{d}" for d in differs(a / sub, b / sub)]
    return out


def main() -> int:
    # Siempre se genera en un directorio temporal fuera del repo: ruff usa su config por defecto y la salida
    # es identica en `generate` y en `--check`.
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "agent_core_app_api"
        generate(out)
        shutil.rmtree(out / ".ruff_cache", ignore_errors=True)
        if "--check" in sys.argv:
            diffs = differs(out, TARGET) if TARGET.exists() else ["no existe src/agent_core_app_api"]
            if diffs:
                print("Drift en src/agent_core_app_api. Ejecuta `pnpm nx run app-api-client-py:generate` y commitea.", file=sys.stderr)
                print("\n".join(diffs), file=sys.stderr)
                return 1
            print("Generated client is up to date.")
            return 0
        if TARGET.exists():
            shutil.rmtree(TARGET)
        shutil.copytree(out, TARGET)
    print(f"Generado {TARGET}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
