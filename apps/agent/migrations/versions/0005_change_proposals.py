"""Propuestas de cambio con aprobacion humana (KAN-107): tabla agent.change_proposals

kind (holiday_hours|closure|price_change|pause), status (pending|approved|rejected|applied|expired), before/after
JSONB, conversation_id (hilo a reanudar), tool_call_id (idempotencia ante la re-ejecucion de la tool tras
`interrupt()`), decided_by/decided_at/decision_note y expires_at. Plan Confluence 2555905 (D8) y 2555935 (T-T5).

Encadenada tras 0006_pgvector_min_version (que solo verifica pgvector y no cambia el esquema) para que haya UNA sola
cabeza sin reescribir una migracion ya existente.

Revision ID: 0005_change_proposals
Revises: 0006_pgvector_min_version
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005_change_proposals"
down_revision: str | None = "0006_pgvector_min_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "change_proposals"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("restaurant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("conversation_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="pending", nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("before", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("after", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("tool_call_id", sa.String(length=200), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("decided_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "kind IN ('holiday_hours', 'closure', 'price_change', 'pause')", name=op.f("ck_change_proposals_kind")
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'applied', 'expired')",
            name=op.f("ck_change_proposals_status"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_change_proposals")),
        schema=SCHEMA,
    )
    op.create_index(
        "uq_change_proposals_tenant_tool_call",
        TABLE,
        ["tenant_id", "tool_call_id"],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("tool_call_id IS NOT NULL"),
    )
    op.create_index("ix_change_proposals_tenant_created", TABLE, ["tenant_id", "created_at"], schema=SCHEMA)
    op.create_index(
        "ix_change_proposals_pending_expires",
        TABLE,
        ["expires_at"],
        schema=SCHEMA,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("ix_change_proposals_pending_expires", table_name=TABLE, schema=SCHEMA)
    op.drop_index("ix_change_proposals_tenant_created", table_name=TABLE, schema=SCHEMA)
    op.drop_index("uq_change_proposals_tenant_tool_call", table_name=TABLE, schema=SCHEMA)
    op.drop_table(TABLE, schema=SCHEMA)
