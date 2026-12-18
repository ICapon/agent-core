"""Memoria larga (KAN-105): extension pgvector y tabla agent.memories

`CREATE EXTENSION vector` en `public` (si no existe; en la BD compartida ya la crea la migracion inicial de la App
API). agent.memories: tenant_id, restaurant_id (NULL = alcance tenant), kind (rule|preference|fact), content,
embedding vector(1536) con modelo y dimension por fila, source_message_id (FK logica), created_by, timestamps y
borrado logico. Indices: (tenant_id, restaurant_id) y HNSW coseno, ambos parciales sobre filas vivas.
Plan Confluence 2228237 (seccion 3) y A1 (OpenAI text-embedding-3-small, 1536 dim).

Revision ID: 0004_memories
Revises: 0003_chat_contracts
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0004_memories"
down_revision: str | None = "0003_chat_contracts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
ROLE = "agent_rw"
VECTOR_SCHEMA = "public"
TABLE = "memories"
DIM = 1536
SCOPE_IX = "ix_memories_tenant_restaurant"
HNSW_IX = "ix_memories_embedding_hnsw"


def upgrade() -> None:
    # Requiere un rol con permiso de CREATE EXTENSION (el de migracion; la imagen es pgvector/pgvector).
    op.execute(f"CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA {VECTOR_SCHEMA}")
    ext_schema = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace "
                "WHERE e.extname = 'vector'"
            )
        )
        .scalar_one()
    )
    if ext_schema != VECTOR_SCHEMA:
        raise RuntimeError(
            f"pgvector esta instalado en el esquema {ext_schema!r}; el agente lo espera en {VECTOR_SCHEMA!r}"
        )
    # agent_rw (search_path = agent) usa el tipo y el operador calificados (`public.<=>`): solo necesita USAGE de
    # busqueda en el esquema (PUBLIC ya lo tiene por defecto). No da acceso a ninguna tabla de `public`.
    op.execute(
        f"""
        DO $$ BEGIN
            IF NOT has_schema_privilege('{ROLE}', '{VECTOR_SCHEMA}', 'USAGE') THEN
                GRANT USAGE ON SCHEMA {VECTOR_SCHEMA} TO {ROLE};
            END IF;
        END $$;
        """
    )

    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("restaurant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("kind", sa.String(length=16), server_default="rule", nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("embedding_model", sa.String(length=100), nullable=False),
        sa.Column("embedding_dim", sa.Integer(), nullable=False),
        sa.Column("source_message_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("kind IN ('rule', 'preference', 'fact')", name=op.f("ck_memories_kind")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_memories")),
        schema=SCHEMA,
    )
    # El tipo vector se declara en SQL (el paquete Python pgvector no es dependencia del agente).
    op.execute(f"ALTER TABLE {SCHEMA}.{TABLE} ADD COLUMN embedding {VECTOR_SCHEMA}.vector({DIM}) NOT NULL")
    op.create_check_constraint(
        op.f("ck_memories_embedding_dim"),
        TABLE,
        f"{VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim",
        schema=SCHEMA,
    )
    op.create_index(
        SCOPE_IX,
        TABLE,
        ["tenant_id", "restaurant_id"],
        schema=SCHEMA,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.execute(
        f"CREATE INDEX {HNSW_IX} ON {SCHEMA}.{TABLE} "
        f"USING hnsw (embedding {VECTOR_SCHEMA}.vector_cosine_ops) WHERE deleted_at IS NULL"
    )


def downgrade() -> None:
    op.drop_index(HNSW_IX, table_name=TABLE, schema=SCHEMA)
    op.drop_index(SCOPE_IX, table_name=TABLE, schema=SCHEMA)
    op.drop_table(TABLE, schema=SCHEMA)
    # La extension se conserva a proposito: es de la BD (la App API tambien la usa en `public`).
