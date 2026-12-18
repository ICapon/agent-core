"""Documentos (KAN-321): tabla agent.document_chunks (chunks + embeddings para busqueda semantica)

Un chunk por fragmento de un documento (`document_id` = media_asset_id de la App API; FK logica, la tabla vive en
otro dueno). Aislamiento por `tenant_id` (= organization_id de la App API). Metadatos desnormalizados (restaurante,
categoria, periodo, titulo) para filtrar y citar sin ir a la App API. Embedding `public.vector(1536)` declarado en SQL
(igual que 0004) con modelo y dimension por fila. Indices: (tenant_id, document_id), (tenant_id, category,
restaurant_id) y HNSW coseno parcial por modelo/dimension (text-embedding-3-small, 1536).
Contrato: docs/documents-contract.md seccion 6.1; plan Confluence 5308417.

Revision ID: 0010_document_chunks
Revises: 0009_proposal_apply_result
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0010_document_chunks"
down_revision: str | None = "0009_proposal_apply_result"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
VECTOR_SCHEMA = "public"
TABLE = "document_chunks"
DIM = 1536
HNSW_MODEL = "text-embedding-3-small"
TENANT_DOC_IX = "ix_document_chunks_tenant_document"
FILTERS_IX = "ix_document_chunks_tenant_filters"
HNSW_IX = "ix_document_chunks_embedding_hnsw"
CATEGORIES = (
    "expense_receipt",
    "supplier_invoice",
    "sales_report",
    "bank_statement",
    "payroll",
    "tax_document",
    "inventory_sheet",
    "contract",
    "menu_or_price_list",
    "other",
)


def upgrade() -> None:
    # 0004 crea la extension y 0006 valida la version; aqui solo se comprueba que el tipo existe.
    exists = (
        op.get_bind()
        .execute(sa.text("SELECT to_regtype(:t) IS NOT NULL"), {"t": f"{VECTOR_SCHEMA}.vector"})
        .scalar_one()
    )
    if not exists:
        raise RuntimeError(
            f"No existe el tipo {VECTOR_SCHEMA}.vector (pgvector); aplica antes la migracion 0004_memories"
        )

    categories = ", ".join(f"'{c}'" for c in CATEGORIES)
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("document_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("restaurant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("category", sa.String(length=32), nullable=True),
        sa.Column("period_from", sa.Date(), nullable=True),
        sa.Column("period_to", sa.Date(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=True),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("section_index", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=True),
        sa.Column("sheet", sa.String(length=200), nullable=True),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("token_count", sa.Integer(), nullable=False),
        sa.Column("source_sha256", sa.String(length=64), nullable=True),
        sa.Column("embedding_model", sa.String(length=100), nullable=False),
        sa.Column("embedding_dim", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_document_chunks")),
        sa.UniqueConstraint("document_id", "chunk_index", name=op.f("uq_document_chunks_document_chunk")),
        sa.CheckConstraint("chunk_index >= 0", name=op.f("ck_document_chunks_chunk_index")),
        sa.CheckConstraint("page IS NULL OR page >= 1", name=op.f("ck_document_chunks_page")),
        sa.CheckConstraint(
            "period_from IS NULL OR period_to IS NULL OR period_to >= period_from",
            name=op.f("ck_document_chunks_period"),
        ),
        sa.CheckConstraint("char_length(text) > 0", name=op.f("ck_document_chunks_text")),
        sa.CheckConstraint(f"category IS NULL OR category IN ({categories})", name=op.f("ck_document_chunks_category")),
        schema=SCHEMA,
    )
    # El tipo vector se declara en SQL (el paquete Python pgvector no es dependencia del agente).
    op.execute(f"ALTER TABLE {SCHEMA}.{TABLE} ADD COLUMN embedding {VECTOR_SCHEMA}.vector({DIM}) NOT NULL")
    op.create_check_constraint(
        op.f("ck_document_chunks_embedding_dim"),
        TABLE,
        f"{VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim",
        schema=SCHEMA,
    )
    op.create_index(TENANT_DOC_IX, TABLE, ["tenant_id", "document_id"], schema=SCHEMA)
    op.create_index(FILTERS_IX, TABLE, ["tenant_id", "category", "restaurant_id"], schema=SCHEMA)
    # Parcial por modelo/dimension: otros modelos (p. ej. fake-bow-v1 en CI) caen a scan secuencial.
    op.execute(
        f"CREATE INDEX {HNSW_IX} ON {SCHEMA}.{TABLE} USING hnsw (embedding {VECTOR_SCHEMA}.vector_cosine_ops) "
        f"WHERE embedding_model = '{HNSW_MODEL}' AND embedding_dim = {DIM}"
    )


def downgrade() -> None:
    op.drop_index(HNSW_IX, table_name=TABLE, schema=SCHEMA)
    op.drop_index(FILTERS_IX, table_name=TABLE, schema=SCHEMA)
    op.drop_index(TENANT_DOC_IX, table_name=TABLE, schema=SCHEMA)
    op.drop_table(TABLE, schema=SCHEMA)
