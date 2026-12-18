"""Vuelca app.openapi() al spec del agente (packages/agent-api-client/openapi/agent.json).

Uso (via Nx):
    pnpm nx run agent:openapi                         # escribe el spec
    pnpm nx run agent:openapi-check                   # falla si el spec versionado difiere (drift)
    pnpm nx run agent:openapi -- --out <ruta.json>    # ruta alterna
"""

import argparse
import json
import sys
from pathlib import Path

from agent_core.main import app

DEFAULT_OUT = Path(__file__).resolve().parents[3] / "packages" / "agent-api-client" / "openapi" / "agent.json"


def render() -> str:
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="ruta del spec (default: lib agent-api-client)")
    parser.add_argument("--check", action="store_true", help="falla si el spec versionado difiere (spec drift)")
    args = parser.parse_args()

    out: Path = args.out.resolve()
    text = render()
    if args.check:
        if not out.exists() or out.read_text() != text:
            print(f"Spec drift en {out}. Ejecuta `pnpm nx run agent:openapi` y commitea.")
            return 1
        print("OpenAPI spec al dia.")
        return 0

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text)
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
