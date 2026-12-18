"""Documentos (KAN-324): tabla agent.document_usage_daily (cuotas y consumo por tenant y dia)

Una fila por (tenant_id, day UTC) con los documentos clasificados, las paginas enviadas a vision y los tokens de
LLM/embeddings consumidos por el pipeline. La usa el worker para aplicar los topes diarios (`AGENT_CORE_DOCUMENTS_DAILY_*`)
de forma atomica entre instancias y sirve de fuente de costo por tenant en el runbook (docs/documents-module.md).
Sin contenido de documentos: solo contadores.

Revision ID: 0011_document_usage
Revises: 0010_document_chunks
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0011_document_usage"
down_revision: str | None = "0010_document_chunks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "document_usage_daily"
COUNTERS = ("documents", "vision_pages", "llm_input_tokens", "llm_output_tokens", "embedding_tokens")


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        *[sa.Column(c, sa.BigInteger(), server_default="0", nullable=False) for c in COUNTERS],
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("tenant_id", "day", name=op.f("pk_document_usage_daily")),
        *[sa.CheckConstraint(f"{c} >= 0", name=op.f(f"ck_document_usage_daily_{c}")) for c in COUNTERS],
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table(TABLE, schema=SCHEMA)
