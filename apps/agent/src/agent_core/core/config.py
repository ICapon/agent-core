from functools import lru_cache

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="AGENT_CORE_", extra="ignore")

    env: str = "local"

    # Postgres: el agente solo usa el rol `agent_rw` (permisos unicamente sobre el esquema `agent`).
    database_url: str = "postgresql+asyncpg://agent_rw:agent_rw@localhost:5442/agent_core"
    # LangGraph checkpointer usa psycopg (no asyncpg)
    checkpoint_database_url: str = "postgresql://agent_rw:agent_rw@localhost:5442/agent_core"
    # Solo para Alembic: rol dueño/admin que crea esquema, rol y tablas. Si es None, se usa database_url.
    migration_database_url: str | None = None
    # Password del rol agent_rw que crea la migracion (en prod debe venir de un secreto).
    agent_rw_password: str = "agent_rw"

    cors_origins: list[str] = ["http://localhost:3100"]

    # LLM
    llm_provider: str = "anthropic"  # anthropic | openai | fake (determinista, solo e2e/CI)
    llm_model: str = "claude-sonnet-5-5"
    anthropic_api_key: str = ""
    openai_api_key: str = ""

    # Contexto que ve el LLM: maximo de mensajes recientes (el historial completo vive en el checkpoint/messages).
    context_max_messages: int = 40

    # Limpieza de checkpoints: hilos sin actividad mas antiguos que N dias se borran (messages se conserva).
    checkpoint_retention_days: int = 30
    # Cada cuantos segundos corre la limpieza periodica dentro del servicio; 0 la desactiva.
    checkpoint_cleanup_interval_seconds: int = 21600

    # Token de servicio compartido con la App API (header X-Service-Token) para endpoints /internal.
    # Si esta vacio, los endpoints internos rechazan todo (falla cerrado).
    service_token: str = ""
    # URL base de la App API (NestJS) para llamar a sus endpoints /internal (AGENT_CORE_API_URL).
    api_url: str = "http://localhost:8100"

    # JWT emitido por la App API (NestJS). Clave compartida HS256; el agente solo valida.
    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    access_cookie_name: str = "agent_core_access_token"

    # --- Memoria larga y embeddings (KAN-105, plan Confluence 2228237 seccion 3, A1) ---
    # auto: fake si llm_provider=fake (e2e/CI), si no openai (usa openai_api_key). Valores: auto | openai | fake.
    embedding_provider: str = "auto"
    embedding_model: str = "text-embedding-3-small"
    # Recuperacion por turno (nodo recall): top-k y similitud coseno minima (0..1).
    memory_recall_top_k: int = 5
    memory_recall_min_score: float = 0.3
    # Cuota de memorias vivas por tenant (las borradas no cuentan).
    memory_max_per_tenant: int = 200

    # --- Titulos automaticos y resumen rodante (KAN-99 / KAN-106, planes Confluence 2555905 y 2228237) ---
    # Modelo barato para titulos y resumenes (mismo proveedor que llm_provider). Vacio = usa llm_model.
    cheap_llm_model: str = "claude-haiku-4-5"
    # Tope de espera de cada gancho con LLM: retrasa `done`, asi que es corto; al vencer se omite sin romper el turno.
    title_timeout_seconds: float = 8.0
    summary_timeout_seconds: float = 20.0
    # El resumen se actualiza cuando hay mas de N mensajes sin resumir; los ultimos `keep_recent` quedan fuera.
    summary_threshold_messages: int = 30
    summary_keep_recent: int = 10
    summary_max_chars: int = 2000

    # --- Router, guardrails y rate limit (KAN-100, plan Confluence 2555905, decision A6) ---
    # Todos configurables por entorno (AGENT_CORE_<CLAVE>).
    router_classifier_enabled: bool = True
    router_min_confidence: float = 0.6  # por debajo, fallback seguro a "general"
    agent_persona: str = ""  # persona/instrucciones base del agente; vacio = DEFAULT_PERSONA (agents/prompts)
    turn_recursion_limit: int = 12  # recursion_limit de LangGraph por turno
    turn_max_tool_calls: int = 6  # tool calls por turno
    turn_max_output_tokens: int = 4096  # tope de tokens de salida por respuesta
    chat_max_input_chars: int = 8000  # mensajes mas largos se rechazan en guard
    rate_limit_user_per_minute: int = 30  # mensajes por usuario y minuto (0 = sin limite)
    rate_limit_tenant_per_minute: int = 120  # mensajes por tenant y minuto (0 = sin limite)
    tool_read_max_retries: int = 2  # reintentos con backoff, solo tools de lectura
    tool_read_backoff_seconds: float = 0.3

    # --- Propuestas con aprobacion humana (KAN-107) ---
    proposal_ttl_hours: int = 24  # una propuesta pendiente expira a las N horas
    proposal_expiry_interval_seconds: int = 300  # cada cuanto correra el job de expiracion; 0 lo desactiva

    # --- Observabilidad (KAN-101): trazas opcionales detras de flag, sin PII por defecto ---
    tracing_enabled: bool = False  # LangSmith/OTel se activan por su propia configuracion si esto es true
    log_pii: bool = False  # true permite contenido de mensajes en logs/trazas (solo depuracion local)

    # --- Langfuse (trazas del agente; Cloud). Apagado por defecto y siempre apagado con llm_provider=fake ---
    langfuse_enabled: bool = False
    # Acepta los nombres estandar del SDK (LANGFUSE_*) o la version con prefijo (AGENT_CORE_LANGFUSE_*).
    langfuse_public_key: str = Field(
        "", validation_alias=AliasChoices("AGENT_CORE_LANGFUSE_PUBLIC_KEY", "LANGFUSE_PUBLIC_KEY")
    )
    langfuse_secret_key: str = Field(
        "", validation_alias=AliasChoices("AGENT_CORE_LANGFUSE_SECRET_KEY", "LANGFUSE_SECRET_KEY")
    )
    # EU por defecto; US: https://us.cloud.langfuse.com
    langfuse_host: str = Field(
        "https://cloud.langfuse.com",
        validation_alias=AliasChoices("AGENT_CORE_LANGFUSE_HOST", "LANGFUSE_BASE_URL", "LANGFUSE_HOST"),
    )
    langfuse_sample_rate: float = 1.0  # fraccion de trazas enviadas (0..1)

    # --- Lock por conversacion (KAN-110) ---
    # TTL del lock de turno: debe superar la duracion maxima de un turno; un proceso caido deja de bloquear al vencer.
    conversation_lock_ttl_seconds: int = 300

    # --- Documents: chunks (KAN-321) ---
    documents_chunk_target_tokens: int = 650  # tamano objetivo de un chunk (tokens estimados)
    documents_chunk_max_tokens: int = 800  # tope duro por chunk
    documents_chunk_overlap_tokens: int = 80  # solape entre chunks consecutivos de una misma seccion
    # --- Documents: extractors (KAN-319) ---
    documents_max_pages: int = 200
    documents_max_sheets: int = 30
    documents_max_rows_per_sheet: int = 5_000
    documents_max_cols_per_sheet: int = 100
    documents_max_chars_total: int = 1_000_000
    documents_ocr_max_pages: int = 20
    documents_max_uncompressed_bytes: int = 209_715_200
    # --- Documents: classifier/worker (KAN-320) ---
    documents_classify_min_confidence: float = 0.85  # por debajo, needs_review (nunca se auto-confirma)
    documents_worker_interval_seconds: int = 10  # 0 = worker desactivado (los tests lo ponen en 0)
    documents_worker_batch: int = 3
    documents_worker_concurrency: int = 2
    documents_classifier_model: str = ""  # vacio = llm_model
    documents_vision_model: str = ""  # vacio = llm_model
    # --- Documents: cuotas y costo (KAN-324) ---
    # Topes por tenant y dia UTC; 0 = sin tope. Al superarse, el job se aplaza (reintento con backoff de la API), no se pierde.
    documents_daily_max_documents: int = 100  # documentos clasificados por tenant/dia
    documents_daily_max_vision_pages: int = 100  # paginas/imagenes enviadas a vision (OCR) por tenant/dia
    # Precios USD por millon de tokens SOLO para el costo estimado de las metricas (no facturan nada; ajustar al proveedor).
    documents_cost_usd_per_mtok_input: float = 3.0
    documents_cost_usd_per_mtok_output: float = 15.0
    documents_cost_usd_per_mtok_embedding: float = 0.02

    @model_validator(mode="after")
    def _check_prod_secrets(self) -> "Settings":
        if self.env != "local" and (self.jwt_secret == "change-me" or len(self.jwt_secret) < 32):
            raise ValueError("AGENT_CORE_JWT_SECRET debe ser un secreto de >=32 caracteres fuera de local")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
