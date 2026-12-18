"""Idempotencia de propuestas por conversacion (review KAN-86): indice unico (tenant, conversacion, tool_call_id)

El indice de 0005 era (tenant_id, tool_call_id): un id de tool call repetido (los proveedores/LLM reutilizan ids como
`call_0`) en OTRA conversacion devolvia la propuesta ya decidida de la primera. Se acota por conversacion.
`conversation_id` es nullable: se normaliza con COALESCE a un UUID nulo para que dos propuestas sin conversacion con
el mismo tool_call_id sigan chocando (en un indice unico los NULL serian siempre distintos).

Revision ID: 0008_proposal_toolcall_conv
Revises: 0007_conversation_locks
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_proposal_toolcall_conv"
down_revision: str | None = "0007_conversation_locks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "change_proposals"
OLD = "uq_change_proposals_tenant_tool_call"
NEW = "uq_change_proposals_tenant_conversation_tool_call"
NIL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.drop_index(OLD, table_name=TABLE, schema=SCHEMA)
    op.create_index(
        NEW,
        TABLE,
        ["tenant_id", sa.text(f"coalesce(conversation_id, '{NIL}'::uuid)"), "tool_call_id"],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("tool_call_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index(NEW, table_name=TABLE, schema=SCHEMA)
    op.create_index(
        OLD,
        TABLE,
        ["tenant_id", "tool_call_id"],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("tool_call_id IS NOT NULL"),
    )
