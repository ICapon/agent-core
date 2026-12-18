"""Baseline del esquema `agent`: rol agent_rw, pgvector, conversaciones, mensajes, locks, memorias, documentos
(chunks y uso diario) y propuestas con aprobacion humana.

Las tablas del checkpointer de LangGraph (`checkpoints*`) las crea `AsyncPostgresSaver.setup()` al arrancar.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from agent_core.core.config import get_settings

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ROLE = "agent_rw"
SCHEMA = "agent"
VECTOR_SCHEMA = "public"
MIN_PGVECTOR = (0, 8, 0)
TABLES = (
    "change_proposals",
    "document_usage_daily",
    "document_chunks",
    "memories",
    "conversation_locks",
    "messages",
    "conversations",
)


def parse_version(raw: str) -> tuple[int, ...]:
    """'0.8.7' -> (0, 8, 7). Comparacion numerica; ignora sufijos no numericos."""
    parts = []
    for piece in raw.split("."):
        digits = "".join(c for c in piece if c.isdigit())
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts)


def check_pgvector_version(installed: str | None) -> None:
    """RuntimeError accionable si pgvector falta o es anterior a 0.8.0 (la busqueda usa `hnsw.iterative_scan`)."""
    wanted = ".".join(map(str, MIN_PGVECTOR))
    if installed is None:
        raise RuntimeError(f"pgvector no esta instalado en esta base de datos; el agente requiere vector >= {wanted}")
    if parse_version(installed) < MIN_PGVECTOR:
        raise RuntimeError(
            f"pgvector {installed} es anterior a {wanted}: actualiza la imagen de Postgres (pgvector/pgvector:pg17) y "
            "ejecuta `ALTER EXTENSION vector UPDATE` (rol dueno de la extension) antes de migrar."
        )


def upgrade() -> None:
    # --- Rol: solo LOGIN, sin superuser ni createdb; los roles son del cluster, por eso el DO idempotente.
    op.execute(
        f"""
        DO $$ BEGIN
            IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '{ROLE}') THEN
                CREATE ROLE {ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
            END IF;
        END $$;
        """
    )
    pw_stmt = (
        op.get_bind()
        .execute(
            sa.text("SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', CAST(:r AS text), CAST(:p AS text))"),
            {"r": ROLE, "p": get_settings().agent_rw_password},
        )
        .scalar_one()
    )
    op.execute(pw_stmt)
    # El checkpointer crea sus tablas sin calificar: el search_path del rol las manda a `agent`.
    op.execute(f"ALTER ROLE {ROLE} SET search_path = {SCHEMA}")

    # --- Esquema: agent_rw solo recibe privilegios aqui; en `public` no tiene ninguno sobre tablas.
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}")
    op.execute(f"GRANT USAGE, CREATE ON SCHEMA {SCHEMA} TO {ROLE}")
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {SCHEMA} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {ROLE}")
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {SCHEMA} GRANT USAGE, SELECT ON SEQUENCES TO {ROLE}")

    # --- pgvector (>= 0.8) en `public`: el tipo y el operador se califican porque agent_rw no lo tiene en su search_path.
    op.execute(f"CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA {VECTOR_SCHEMA}")
    bind = op.get_bind()
    check_pgvector_version(bind.execute(sa.text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")).scalar())
    ext_schema = bind.execute(
        sa.text(
            "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'"
        )
    ).scalar_one()
    if ext_schema != VECTOR_SCHEMA:
        raise RuntimeError(f"pgvector esta instalado en el esquema {ext_schema!r}; el agente lo espera en {VECTOR_SCHEMA!r}")
    op.execute(
        f"""
        DO $$ BEGIN
            IF NOT has_schema_privilege('{ROLE}', '{VECTOR_SCHEMA}', 'USAGE') THEN
                GRANT USAGE ON SCHEMA {VECTOR_SCHEMA} TO {ROLE};
            END IF;
        END $$;
        """
    )

    # --- Conversaciones y mensajes
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.conversations (
            id UUID NOT NULL,
            tenant_id UUID NOT NULL,
            user_id UUID NOT NULL,
            title VARCHAR(200),
            title_source VARCHAR(8) DEFAULT 'auto' NOT NULL,
            last_seq INTEGER DEFAULT 0 NOT NULL,
            summary TEXT,
            summary_upto_seq INTEGER,
            archived_at TIMESTAMPTZ,
            deleted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            CONSTRAINT pk_conversations PRIMARY KEY (id),
            CONSTRAINT ck_conversations_title_source CHECK (title_source IN ('auto', 'user'))
        )
        """
    )
    op.execute(
        f"CREATE INDEX ix_conversations_tenant_user_updated ON {SCHEMA}.conversations (tenant_id, user_id, updated_at)"
    )
    op.execute(
        f"CREATE INDEX ix_conversations_tenant_user_archived_updated ON {SCHEMA}.conversations "
        "(tenant_id, user_id, archived_at, updated_at DESC)"
    )
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.messages (
            id UUID NOT NULL,
            conversation_id UUID NOT NULL,
            seq INTEGER NOT NULL,
            role VARCHAR(16) NOT NULL,
            content JSONB NOT NULL,
            content_version INTEGER DEFAULT 1 NOT NULL,
            status VARCHAR(16) DEFAULT 'complete' NOT NULL,
            parent_message_id UUID,
            model VARCHAR(100),
            input_tokens INTEGER,
            output_tokens INTEGER,
            latency_ms INTEGER,
            created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            CONSTRAINT pk_messages PRIMARY KEY (id),
            CONSTRAINT uq_messages_conversation_seq UNIQUE (conversation_id, seq),
            CONSTRAINT ck_messages_role CHECK (role IN ('user', 'assistant', 'system', 'tool')),
            CONSTRAINT ck_messages_status CHECK (status IN ('complete', 'interrupted', 'error')),
            CONSTRAINT fk_messages_conversation_id_conversations FOREIGN KEY (conversation_id)
                REFERENCES {SCHEMA}.conversations (id) ON DELETE CASCADE,
            CONSTRAINT fk_messages_parent_message_id_messages FOREIGN KEY (parent_message_id)
                REFERENCES {SCHEMA}.messages (id) ON DELETE SET NULL
        )
        """
    )
    op.execute(
        f"CREATE INDEX ix_messages_parent_message_id ON {SCHEMA}.messages (parent_message_id) "
        "WHERE parent_message_id IS NOT NULL"
    )
    # Lock por conversacion: un turno a la vez; `expires_at` lo hace tolerante a caidas.
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.conversation_locks (
            conversation_id UUID NOT NULL,
            tenant_id UUID NOT NULL,
            owner UUID NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            CONSTRAINT pk_conversation_locks PRIMARY KEY (conversation_id),
            CONSTRAINT fk_conversation_locks_conversation_id_conversations FOREIGN KEY (conversation_id)
                REFERENCES {SCHEMA}.conversations (id) ON DELETE CASCADE
        )
        """
    )
    op.execute(f"CREATE INDEX ix_conversation_locks_expires ON {SCHEMA}.conversation_locks (expires_at)")

    # --- Memoria larga
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.memories (
            id UUID NOT NULL,
            tenant_id UUID NOT NULL,
            kind VARCHAR(16) DEFAULT 'rule' NOT NULL,
            content TEXT NOT NULL,
            embedding {VECTOR_SCHEMA}.vector(1536) NOT NULL,
            embedding_model VARCHAR(100) NOT NULL,
            embedding_dim INTEGER NOT NULL,
            source_message_id UUID,
            created_by UUID NOT NULL,
            created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            deleted_at TIMESTAMPTZ,
            CONSTRAINT pk_memories PRIMARY KEY (id),
            CONSTRAINT ck_memories_kind CHECK (kind IN ('rule', 'preference', 'fact')),
            CONSTRAINT ck_memories_embedding_dim CHECK ({VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim)
        )
        """
    )
    op.execute(f"CREATE INDEX ix_memories_tenant ON {SCHEMA}.memories (tenant_id) WHERE deleted_at IS NULL")
    op.execute(
        f"CREATE INDEX ix_memories_embedding_hnsw ON {SCHEMA}.memories "
        f"USING hnsw (embedding {VECTOR_SCHEMA}.vector_cosine_ops) WHERE deleted_at IS NULL"
    )

    # --- Documentos: chunks indexados y uso diario por tenant
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.document_chunks (
            id UUID NOT NULL,
            tenant_id UUID NOT NULL,
            document_id UUID NOT NULL,
            category VARCHAR(32),
            period_from DATE,
            period_to DATE,
            title VARCHAR(200),
            chunk_index INTEGER NOT NULL,
            section_index INTEGER NOT NULL,
            page INTEGER,
            sheet VARCHAR(200),
            text TEXT NOT NULL,
            token_count INTEGER NOT NULL,
            source_sha256 VARCHAR(64),
            embedding {VECTOR_SCHEMA}.vector(1536) NOT NULL,
            embedding_model VARCHAR(100) NOT NULL,
            embedding_dim INTEGER NOT NULL,
            created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            CONSTRAINT pk_document_chunks PRIMARY KEY (id),
            CONSTRAINT uq_document_chunks_document_chunk UNIQUE (document_id, chunk_index),
            CONSTRAINT ck_document_chunks_chunk_index CHECK (chunk_index >= 0),
            CONSTRAINT ck_document_chunks_page CHECK (page IS NULL OR page >= 1),
            CONSTRAINT ck_document_chunks_period CHECK (period_from IS NULL OR period_to IS NULL OR period_to >= period_from),
            CONSTRAINT ck_document_chunks_text CHECK (char_length(text) > 0),
            CONSTRAINT ck_document_chunks_category CHECK (category IS NULL OR category IN (
                'expense_receipt', 'supplier_invoice', 'bank_statement', 'payroll', 'tax_document',
                'inventory_sheet', 'contract', 'other')),
            CONSTRAINT ck_document_chunks_embedding_dim CHECK ({VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim)
        )
        """
    )
    op.execute(f"CREATE INDEX ix_document_chunks_tenant_document ON {SCHEMA}.document_chunks (tenant_id, document_id)")
    op.execute(f"CREATE INDEX ix_document_chunks_tenant_filters ON {SCHEMA}.document_chunks (tenant_id, category)")
    op.execute(
        f"CREATE INDEX ix_document_chunks_embedding_hnsw ON {SCHEMA}.document_chunks "
        f"USING hnsw (embedding {VECTOR_SCHEMA}.vector_cosine_ops) "
        "WHERE embedding_model = 'text-embedding-3-small' AND embedding_dim = 1536"
    )
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.document_usage_daily (
            tenant_id UUID NOT NULL,
            day DATE NOT NULL,
            documents BIGINT DEFAULT 0 NOT NULL,
            vision_pages BIGINT DEFAULT 0 NOT NULL,
            llm_input_tokens BIGINT DEFAULT 0 NOT NULL,
            llm_output_tokens BIGINT DEFAULT 0 NOT NULL,
            embedding_tokens BIGINT DEFAULT 0 NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            CONSTRAINT pk_document_usage_daily PRIMARY KEY (tenant_id, day),
            CONSTRAINT ck_document_usage_daily_documents CHECK (documents >= 0),
            CONSTRAINT ck_document_usage_daily_vision_pages CHECK (vision_pages >= 0),
            CONSTRAINT ck_document_usage_daily_llm_input_tokens CHECK (llm_input_tokens >= 0),
            CONSTRAINT ck_document_usage_daily_llm_output_tokens CHECK (llm_output_tokens >= 0),
            CONSTRAINT ck_document_usage_daily_embedding_tokens CHECK (embedding_tokens >= 0)
        )
        """
    )

    # --- Propuestas con aprobacion humana (`kind` abierto: lo valida el registro de handlers del agente)
    op.execute(
        f"""
        CREATE TABLE {SCHEMA}.change_proposals (
            id UUID NOT NULL,
            tenant_id UUID NOT NULL,
            conversation_id UUID,
            kind VARCHAR(64) NOT NULL,
            status VARCHAR(16) DEFAULT 'pending' NOT NULL,
            summary TEXT NOT NULL,
            before JSONB NOT NULL,
            after JSONB NOT NULL,
            tool_call_id VARCHAR(200),
            created_by UUID NOT NULL,
            decided_by UUID,
            decided_at TIMESTAMPTZ,
            decision_note TEXT,
            applied_at TIMESTAMPTZ,
            apply_result JSONB,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
            CONSTRAINT pk_change_proposals PRIMARY KEY (id),
            CONSTRAINT ck_change_proposals_status CHECK (
                status IN ('pending', 'approved', 'rejected', 'applied', 'expired', 'error'))
        )
        """
    )
    op.execute(f"CREATE INDEX ix_change_proposals_tenant_created ON {SCHEMA}.change_proposals (tenant_id, created_at)")
    op.execute(
        f"CREATE INDEX ix_change_proposals_pending_expires ON {SCHEMA}.change_proposals (expires_at) "
        "WHERE status = 'pending'"
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_change_proposals_tenant_conversation_tool_call ON {SCHEMA}.change_proposals "
        "(tenant_id, coalesce(conversation_id, '00000000-0000-0000-0000-000000000000'::uuid), tool_call_id) "
        "WHERE tool_call_id IS NOT NULL"
    )


def downgrade() -> None:
    for t in TABLES:
        op.execute(f"DROP TABLE IF EXISTS {SCHEMA}.{t} CASCADE")
    for t in ("checkpoint_writes", "checkpoint_blobs", "checkpoints", "checkpoint_migrations"):
        op.execute(f"DROP TABLE IF EXISTS {SCHEMA}.{t}")
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {SCHEMA} REVOKE ALL ON TABLES FROM {ROLE}")
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {SCHEMA} REVOKE ALL ON SEQUENCES FROM {ROLE}")
    op.execute(f"REVOKE ALL ON SCHEMA {SCHEMA} FROM {ROLE}")
    # El esquema (con la tabla de versiones), el rol y la extension se conservan a proposito (son del cluster/BD).
