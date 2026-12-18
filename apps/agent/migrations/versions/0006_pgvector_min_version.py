"""Verifica pgvector >= 0.8.0 (KAN-112)

La busqueda de memorias (`repositories/memories.py`) usa `SET LOCAL hnsw.iterative_scan = strict_order` para que el
indice HNSW siga escaneando hasta reunir top-k filas del tenant filtrado. Ese parametro existe desde pgvector 0.8.0;
en versiones anteriores no tiene efecto y un tenant pequeno podria quedarse sin resultados. La 0004 ya aplicada no
se edita: esta migracion falla con un mensaje claro si la extension instalada es anterior (no cambia el esquema).

Solucion si falla: actualizar la imagen de Postgres (`pgvector/pgvector:pg17` trae >= 0.8) y ejecutar
`ALTER EXTENSION vector UPDATE` con el rol dueno de la extension; despues, `alembic upgrade head` de nuevo.

Revision ID: 0006_pgvector_min_version
Revises: 0004_memories
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006_pgvector_min_version"
down_revision: str | None = "0004_memories"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MIN_VERSION = (0, 8, 0)


def parse_version(raw: str) -> tuple[int, ...]:
    """'0.8.7' -> (0, 8, 7). Comparacion numerica ('0.10.0' > '0.8.0'); ignora sufijos no numericos."""
    parts = []
    for piece in raw.split("."):
        digits = "".join(c for c in piece if c.isdigit())
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts)


def check_pgvector_version(installed: str | None) -> None:
    """RuntimeError con un mensaje accionable si pgvector falta o es anterior a MIN_VERSION."""
    wanted = ".".join(map(str, MIN_VERSION))
    if installed is None:
        raise RuntimeError(f"pgvector no esta instalado en esta base de datos; el agente requiere vector >= {wanted}")
    if parse_version(installed) < MIN_VERSION:
        raise RuntimeError(
            f"pgvector {installed} es anterior a {wanted}: hnsw.iterative_scan no tendria efecto y la busqueda de "
            "memorias por tenant podria devolver menos resultados. Actualiza la imagen de Postgres y ejecuta "
            "`ALTER EXTENSION vector UPDATE` (rol dueno de la extension) antes de migrar."
        )


def upgrade() -> None:
    installed = op.get_bind().execute(sa.text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")).scalar()
    check_pgvector_version(installed)


def downgrade() -> None:
    # Solo verifica: no hay nada que deshacer.
    pass
