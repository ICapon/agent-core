"""conversations.restaurant_id (nullable) + indice para filtrar por restaurante

Revision ID: 0002_conversation_restaurant
Revises: 0001_agent_schema
Create Date: 2026-11-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002_conversation_restaurant"
down_revision: str | None = "0001_agent_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "ix_conversations_tenant_user_restaurant_updated"


def upgrade() -> None:
    # Nullable: las conversaciones existentes quedan en NULL (sin restaurante).
    op.add_column(
        "conversations", sa.Column("restaurant_id", postgresql.UUID(as_uuid=True), nullable=True), schema="agent"
    )
    op.create_index(INDEX, "conversations", ["tenant_id", "user_id", "restaurant_id", "updated_at"], schema="agent")


def downgrade() -> None:
    op.drop_index(INDEX, table_name="conversations", schema="agent")
    op.drop_column("conversations", "restaurant_id", schema="agent")
