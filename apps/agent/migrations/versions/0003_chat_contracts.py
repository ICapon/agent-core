"""Contratos del chatbot (KAN-96): columnas nuevas en messages y conversations

messages: content_version, parent_message_id (FK autorreferente, SET NULL), model, input_tokens, output_tokens,
latency_ms. conversations: title_source (auto|user), summary, summary_upto_seq, archived_at, deleted_at e indice
(tenant_id, user_id, archived_at, updated_at DESC). Plan Confluence 2555905 (D3, D5) y 2228237 (resumen rodante).

Revision ID: 0003_chat_contracts
Revises: 0002_conversation_restaurant
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0003_chat_contracts"
down_revision: str | None = "0002_conversation_restaurant"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
PARENT_FK = "fk_messages_parent_message_id_messages"
PARENT_IX = "ix_messages_parent_message_id"
TITLE_SOURCE_CK = "ck_conversations_title_source"
ARCHIVED_IX = "ix_conversations_tenant_user_archived_updated"

MESSAGE_COLUMNS = ("latency_ms", "output_tokens", "input_tokens", "model", "parent_message_id", "content_version")
CONVERSATION_COLUMNS = ("deleted_at", "archived_at", "summary_upto_seq", "summary", "title_source")


def upgrade() -> None:
    # --- messages. Defaults de servidor: las filas existentes quedan en content_version=1 (solo partes `text`).
    op.add_column(
        "messages", sa.Column("content_version", sa.Integer(), server_default="1", nullable=False), schema=SCHEMA
    )
    op.add_column(
        "messages", sa.Column("parent_message_id", postgresql.UUID(as_uuid=True), nullable=True), schema=SCHEMA
    )
    op.add_column("messages", sa.Column("model", sa.String(length=100), nullable=True), schema=SCHEMA)
    op.add_column("messages", sa.Column("input_tokens", sa.Integer(), nullable=True), schema=SCHEMA)
    op.add_column("messages", sa.Column("output_tokens", sa.Integer(), nullable=True), schema=SCHEMA)
    op.add_column("messages", sa.Column("latency_ms", sa.Integer(), nullable=True), schema=SCHEMA)
    op.create_foreign_key(
        op.f(PARENT_FK),
        "messages",
        "messages",
        ["parent_message_id"],
        ["id"],
        source_schema=SCHEMA,
        referent_schema=SCHEMA,
        ondelete="SET NULL",
    )
    op.create_index(
        PARENT_IX,
        "messages",
        ["parent_message_id"],
        schema=SCHEMA,
        postgresql_where=sa.text("parent_message_id IS NOT NULL"),
    )

    # --- conversations. Las existentes quedan con title_source=auto (titulo = inicio del primer mensaje).
    op.add_column(
        "conversations",
        sa.Column("title_source", sa.String(length=8), server_default="auto", nullable=False),
        schema=SCHEMA,
    )
    op.add_column("conversations", sa.Column("summary", sa.Text(), nullable=True), schema=SCHEMA)
    op.add_column("conversations", sa.Column("summary_upto_seq", sa.Integer(), nullable=True), schema=SCHEMA)
    op.add_column("conversations", sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True), schema=SCHEMA)
    op.add_column("conversations", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True), schema=SCHEMA)
    op.create_check_constraint(
        op.f(TITLE_SOURCE_CK), "conversations", "title_source IN ('auto', 'user')", schema=SCHEMA
    )
    op.create_index(
        ARCHIVED_IX,
        "conversations",
        ["tenant_id", "user_id", "archived_at", sa.text("updated_at DESC")],
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_index(ARCHIVED_IX, table_name="conversations", schema=SCHEMA)
    op.drop_constraint(op.f(TITLE_SOURCE_CK), "conversations", type_="check", schema=SCHEMA)
    for col in CONVERSATION_COLUMNS:
        op.drop_column("conversations", col, schema=SCHEMA)

    op.drop_index(PARENT_IX, table_name="messages", schema=SCHEMA)
    op.drop_constraint(op.f(PARENT_FK), "messages", type_="foreignkey", schema=SCHEMA)
    for col in MESSAGE_COLUMNS:
        op.drop_column("messages", col, schema=SCHEMA)
