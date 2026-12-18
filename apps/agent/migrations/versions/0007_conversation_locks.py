"""Lock por conversacion (KAN-110): tabla agent.conversation_locks

Una fila = un turno de chat en curso sobre esa conversacion. `expires_at` hace el lock tolerante a caidas (un proceso
que muere sin liberar deja un lock que vence solo). FK a conversations con ON DELETE CASCADE.

Revision ID: 0007_conversation_locks
Revises: 0005_change_proposals
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007_conversation_locks"
down_revision: str | None = "0005_change_proposals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "conversation_locks"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("conversation_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            [f"{SCHEMA}.conversations.id"],
            name=op.f("fk_conversation_locks_conversation_id_conversations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("conversation_id", name=op.f("pk_conversation_locks")),
        schema=SCHEMA,
    )
    op.create_index("ix_conversation_locks_expires", TABLE, ["expires_at"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_index("ix_conversation_locks_expires", table_name=TABLE, schema=SCHEMA)
    op.drop_table(TABLE, schema=SCHEMA)
