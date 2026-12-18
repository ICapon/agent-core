export const APP_CONFIG = Symbol('APP_CONFIG');

export type SameSite = 'lax' | 'strict' | 'none';

export interface AppConfig {
  env: string;
  port: number;
  databaseUrl: string;
  /** Token de servicio (AGENT_CORE_SERVICE_TOKEN) para /internal/*. Vacio = endpoints internos cerrados. */
  serviceToken: string;
  /**
   * AGENT_CORE_EXPOSE_INTERNAL_DOCS: sirve GET /api/docs-internal-json (spec de /internal, para generar el cliente
   * Python en modo live). Por defecto solo en AGENT_CORE_ENV=local; fuera de local hay que activarlo explicitamente.
   */
  exposeInternalDocs: boolean;
  /** URL publica de la web (AGENT_CORE_WEB_URL), base de los enlaces de invitacion. */
  webBaseUrl: string;
  /** Cifrado de credenciales de plataformas: claves AES-256 (base64) por version; `currentVersion` cifra, todas descifran. */
  credentials: { currentVersion: number; keys: Record<number, string> };
  /** Uber Eats Marketplace (KAN-67). Sin `clientId` la integracion queda deshabilitada (el cliente falla al usarse). */
  uberEats: {
    /** 'sandbox' (test-api.uber.com) o 'production' (api.uber.com). El dominio del token debe coincidir con el de la API. */
    environment: 'sandbox' | 'production';
    clientId: string;
    clientSecret: string;
    /** URL de callback registrada en el dashboard de Uber (…/api/v1/integrations/ubereats/callback). */
    redirectUri: string;
    /** Pull periodico del menu (KAN-137): respaldo, porque Uber no publica un evento de cambio de menu. */
    menuSync: {
      /** Periodo (s) del barrido de tiendas conectadas. 0 = desactivado (los tests lo invocan a mano). */
      intervalSeconds: number;
    };
    /** Reporting API (KAN-152): job nocturno de solicitud/descarga/ingesta de reportes CSV. */
    reports: {
      /** Scope OAuth del token de reportes. SUPUESTO (`eats.report`), sin verificar. */
      scope: string;
      /** Periodo (s) del tick del job (sondeo + solicitud si toca). 0 = desactivado (los tests lo invocan a mano). */
      intervalSeconds: number;
      /** Hora UTC (0-23) a partir de la cual se solicita el lote diario. */
      runHourUtc: number;
      /** Dias que se vuelven a pedir antes del ultimo dia asentado (asentamiento de 72 h + ajustes). */
      resyncDays: number;
      /** Dias hacia atras en la primera sincronizacion. */
      initialLookbackDays: number;
      /** Intentos de sondeo/descarga/ingesta por job antes de `failed`. */
      maxJobAttempts: number;
      /** Un job sin resultado tras estas horas se marca `failed`. */
      maxJobAgeHours: number;
      /** Dias que se conserva el CSV crudo (puede contener PII). */
      fileRetentionDays: number;
      /** Reportes operativos y de resenas (T5) ademas de los financieros. */
      includeOperational: boolean;
    };
    /** Procesamiento asincrono de webhooks (outbox en Postgres). */
    webhook: {
      /** Signing Key del webhook (dashboard de Uber, Basic HMAC). Si falta se usa `clientSecret` (la guia de Uber habla de "client secret"). */
      signingKey: string;
      /** Periodo del worker (s). 0 = desactivado (los tests lo invocan a mano). */
      workerIntervalSeconds: number;
      /** Dias que se conserva el payload de eventos ya procesados. */
      retentionDays: number;
      /** Intentos de procesamiento antes de marcar el evento como `failed`. */
      maxAttempts: number;
    };
  };
  /**
   * Meta (Facebook / Instagram / Ads) integration (epic KAN-244). Without `appSecret` the compliance callbacks answer 503.
   * Never log `appSecret`. All of it is configured in the Meta App Dashboard.
   */
  meta: {
    appId: string;
    appSecret: string;
    /** `config_id` of the Facebook Login for Business Configuration. */
    configId: string;
    /** OAuth redirect URI registered in the dashboard (…/api/v1/integrations/meta/callback). */
    redirectUri: string;
    /** `hub.verify_token` for the webhook GET verification. */
    verifyToken: string;
    /** Graph API version pinned explicitly (e.g. `v27.0`). */
    graphVersion: string;
    /** Public HTTPS origin of the platform; builds the data-deletion status URL returned to Meta. */
    publicBaseUrl: string;
    /** appSecret set. */
    enabled: boolean;
  };
  /** Generic background jobs (KAN-278): worker over the `jobs` table. */
  jobs: {
    /** Poll period (s). 0 = disabled (tests call `runOnce()` by hand). */
    workerIntervalSeconds: number;
    /** Max jobs claimed per poll. */
    batchSize: number;
    /** A `running` job locked longer than this (s) is considered abandoned and re-queued. */
    leaseSeconds: number;
    /** Days to keep finished (`done`) jobs. */
    retentionDays: number;
  };
  /** Telegram bot channel (KAN-357). Without `botToken` the feature is disabled. Never log the token or the secret. */
  telegram: {
    botToken: string;
    /** Bot username without `@`, used for deep links `https://t.me/<username>?start=<token>`. */
    botUsername: string;
    /** `secret_token` of setWebhook; Telegram echoes it in `X-Telegram-Bot-Api-Secret-Token`. */
    webhookSecret: string;
    /** Public HTTPS origin of the platform (nginx). When set, the webhook is registered on bootstrap. */
    publicUrl: string;
    /** Lifetime of a link token, in minutes. */
    linkTokenTtlMinutes: number;
    /** Max duration of one agent chat turn relayed to Telegram (ms). */
    agentTimeoutMs: number;
    /** TTL (seconds) of the short-lived JWT minted per agent call on behalf of a linked user. */
    agentTokenTtlSeconds: number;
    /** botToken set. */
    enabled: boolean;
  };
  /** Modulo de imagenes (KAN-240). Sin `bucket` el modulo queda deshabilitado (los endpoints responden 503). */
  media: {
    /** S3_BUCKET. Vacio = deshabilitado. */
    bucket: string;
    region: string;
    /** S3_ENDPOINT: vacio en AWS real; MinIO en local/CI. */
    endpoint: string;
    /** S3_FORCE_PATH_STYLE: true para MinIO. */
    forcePathStyle: boolean;
    /** S3_PUBLIC_BASE_URL: dominio CloudFront para `visibility=public`. Vacio = siempre presigned GET. */
    publicBaseUrl: string;
    /** S3_KEY_PREFIX: first segment of every object key. Defaults to AGENT_CORE_ENV; set it to isolate this deployment inside a shared bucket. */
    keyPrefix: string;
    maxBytes: number;
    presignTtlSeconds: number;
    allowedMime: string[];
    /** Un `pending` (subida directa sin completar) mas viejo que esto pasa a `failed` y se borra su objeto. */
    pendingExpiryMinutes: number;
    /** Periodo (s) del job de limpieza de pendientes. 0 = desactivado (los tests lo invocan a mano). */
    cleanupIntervalSeconds: number;
    /** Dias que un asset `deleted` conserva su objeto antes de la purga definitiva. */
    deletedRetentionDays: number;
  };
  /** Documentos (KAN-318): familia `document` de media + cola de jobs del agente. */
  documents: {
    /** Tamano maximo de un archivo de la familia documento (las imagenes bajo kinds de documento usan `media.maxBytes`). */
    maxBytes: number;
    allowedMime: string[];
    /** Tope de la suma descomprimida de un OOXML. */
    maxUncompressedBytes: number;
    maxZipEntries: number;
    /** Retencion del soft delete de kinds de documento. */
    deletedRetentionDays: number;
    jobLeaseSeconds: number;
    jobMaxAttempts: number;
    /** TTL de la URL presignada que usa el agente para descargar el original. */
    internalPresignTtlSeconds: number;
    /** Cuotas por organizacion de los kinds de documento (KAN-324). */
    quota: {
      /** Maximo de documentos vivos (`ready` o `pending`, sin borrar). */
      maxDocuments: number;
      /** Suma maxima de `size_bytes` de esos documentos. */
      maxBytes: number;
      /** Maximo de subidas iniciadas en las ultimas 24 h (ventana movil). */
      maxUploadsPerDay: number;
    };
  };
  /** Cliente hacia el agente (borrado de datos de tenant). */
  agent: {
    /** AGENT_URL, p.ej. http://agent:8200. Vacio = sin agente: el borrado queda como pendiente. */
    url: string;
    /** Intentos por llamada antes de dejar la tarea pendiente. */
    retryAttempts: number;
    /** Backoff base (ms); se duplica en cada reintento. */
    retryBaseMs: number;
    /** Timeout por peticion (ms). */
    timeoutMs: number;
    /** Periodo del job de reconciliacion (segundos). 0 = desactivado. */
    reconcileIntervalSeconds: number;
  };
  jwt: {
    secret: string;
    algorithm: 'HS256';
    accessTtlMinutes: number;
    refreshTtlDays: number;
  };
  cookies: {
    secure: boolean;
    sameSite: SameSite;
    domain?: string;
    accessName: string;
    refreshName: string;
    sessionName: string;
  };
  rateLimit: {
    attempts: number;
    windowSeconds: number;
  };
}

const DEFAULT_DOCUMENT_MIME = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'text/plain',
].join(',');
const DEFAULT_DATABASE_URL = 'postgresql://agent_core:agent_core@localhost:5442/agent_core';
const WEAK_SECRET = 'change-me';

function int(value: string | undefined, fallback: number): number {
  const parsed = value === undefined || value === '' ? NaN : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** AGENT_CORE_CREDENTIALS_KEY (version AGENT_CORE_CREDENTIALS_KEY_VERSION, def. 1) + AGENT_CORE_CREDENTIALS_OLD_KEYS="1:<b64>,2:<b64>". */
function credentialKeys(env: NodeJS.ProcessEnv): { currentVersion: number; keys: Record<number, string> } {
  const currentVersion = int(env.AGENT_CORE_CREDENTIALS_KEY_VERSION, 1);
  if (currentVersion < 1 || currentVersion > 255) throw new Error('AGENT_CORE_CREDENTIALS_KEY_VERSION debe estar entre 1 y 255');
  const keys: Record<number, string> = {};
  for (const part of (env.AGENT_CORE_CREDENTIALS_OLD_KEYS ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const [v, k] = part.split(':');
    if (!v || !k || !Number.isInteger(Number(v))) throw new Error('AGENT_CORE_CREDENTIALS_OLD_KEYS debe ser "version:clave_base64,..."');
    keys[Number(v)] = k;
  }
  if (env.AGENT_CORE_CREDENTIALS_KEY) keys[currentVersion] = env.AGENT_CORE_CREDENTIALS_KEY;
  return { currentVersion, keys };
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

/**
 * Lee y valida la configuracion desde variables de entorno.
 * El secreto JWT es AGENT_CORE_JWT_SECRET: el mismo que valida el agente (apps/agent).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const appEnv = env.AGENT_CORE_ENV ?? 'local';
  const secret = env.AGENT_CORE_JWT_SECRET ?? WEAK_SECRET;
  if (appEnv !== 'local' && (secret === WEAK_SECRET || secret.length < 32)) {
    throw new Error('AGENT_CORE_JWT_SECRET debe ser un secreto de >=32 caracteres fuera de local');
  }
  const credentials = credentialKeys(env);
  // opcional hasta usar plataformas (el cifrador falla al usarse sin clave); si viene, debe ser valida
  for (const [v, k] of Object.entries(credentials.keys)) {
    if (Buffer.from(k, 'base64').length !== 32) throw new Error(`La clave de credenciales v${v} debe ser AES-256 (32 bytes en base64)`);
  }
  const sameSite = (env.AGENT_CORE_COOKIE_SAMESITE ?? 'lax').toLowerCase();
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    throw new Error('AGENT_CORE_COOKIE_SAMESITE debe ser lax, strict o none');
  }
  return {
    env: appEnv,
    port: int(env.PORT, 8100),
    databaseUrl: env.DATABASE_URL || DEFAULT_DATABASE_URL,
    serviceToken: env.AGENT_CORE_SERVICE_TOKEN ?? '',
    credentials,
    uberEats: {
      environment: env.AGENT_CORE_UBER_ENV === 'production' ? 'production' : 'sandbox',
      clientId: env.AGENT_CORE_UBER_CLIENT_ID ?? '',
      clientSecret: env.AGENT_CORE_UBER_CLIENT_SECRET ?? '',
      redirectUri: env.AGENT_CORE_UBER_REDIRECT_URI ?? '',
      menuSync: { intervalSeconds: Math.max(0, int(env.AGENT_CORE_UBER_MENU_SYNC_INTERVAL_SECONDS, 900)) },
      reports: {
        scope: env.AGENT_CORE_UBER_REPORT_SCOPE || 'eats.report',
        intervalSeconds: Math.max(0, int(env.AGENT_CORE_UBER_REPORTS_INTERVAL_SECONDS, 900)),
        runHourUtc: Math.min(23, Math.max(0, int(env.AGENT_CORE_UBER_REPORTS_RUN_HOUR_UTC, 8))),
        resyncDays: Math.max(0, int(env.AGENT_CORE_UBER_REPORTS_RESYNC_DAYS, 5)),
        initialLookbackDays: Math.max(1, int(env.AGENT_CORE_UBER_REPORTS_INITIAL_LOOKBACK_DAYS, 7)),
        maxJobAttempts: Math.max(1, int(env.AGENT_CORE_UBER_REPORTS_MAX_ATTEMPTS, 5)),
        maxJobAgeHours: Math.max(1, int(env.AGENT_CORE_UBER_REPORTS_MAX_AGE_HOURS, 36)),
        fileRetentionDays: Math.max(1, int(env.AGENT_CORE_UBER_REPORTS_FILE_RETENTION_DAYS, 30)),
        includeOperational: bool(env.AGENT_CORE_UBER_REPORTS_OPERATIONAL, false),
      },
      webhook: {
        signingKey: env.AGENT_CORE_UBER_WEBHOOK_SIGNING_KEY || env.AGENT_CORE_UBER_CLIENT_SECRET || '',
        workerIntervalSeconds: Math.max(0, int(env.AGENT_CORE_UBER_WEBHOOK_WORKER_INTERVAL_SECONDS, 5)),
        retentionDays: Math.max(1, int(env.AGENT_CORE_UBER_WEBHOOK_RETENTION_DAYS, 14)),
        maxAttempts: Math.max(1, int(env.AGENT_CORE_UBER_WEBHOOK_MAX_ATTEMPTS, 5)),
      },
    },
    meta: {
      appId: env.AGENT_CORE_META_APP_ID ?? '',
      appSecret: env.AGENT_CORE_META_APP_SECRET ?? '',
      configId: env.AGENT_CORE_META_CONFIG_ID ?? '',
      redirectUri: env.AGENT_CORE_META_REDIRECT_URI ?? '',
      verifyToken: env.AGENT_CORE_META_VERIFY_TOKEN ?? '',
      graphVersion: env.AGENT_CORE_META_GRAPH_VERSION || 'v27.0',
      publicBaseUrl: (env.AGENT_CORE_META_PUBLIC_BASE_URL ?? '').replace(/\/+$/, ''),
      enabled: Boolean(env.AGENT_CORE_META_APP_SECRET),
    },
    jobs: {
      workerIntervalSeconds: Math.max(0, int(env.AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS, 5)),
      batchSize: Math.max(1, int(env.AGENT_CORE_JOBS_BATCH_SIZE, 10)),
      leaseSeconds: Math.max(1, int(env.AGENT_CORE_JOBS_LEASE_SECONDS, 600)),
      retentionDays: Math.max(1, int(env.AGENT_CORE_JOBS_RETENTION_DAYS, 14)),
    },
    telegram: {
      botToken: env.AGENT_CORE_TELEGRAM_BOT_TOKEN ?? '',
      botUsername: (env.AGENT_CORE_TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, ''),
      webhookSecret: env.AGENT_CORE_TELEGRAM_WEBHOOK_SECRET ?? '',
      publicUrl: (env.AGENT_CORE_TELEGRAM_PUBLIC_URL ?? '').replace(/\/+$/, ''),
      linkTokenTtlMinutes: Math.max(1, int(env.AGENT_CORE_TELEGRAM_LINK_TOKEN_TTL_MINUTES, 10)),
      agentTimeoutMs: Math.max(1000, int(env.AGENT_CORE_TELEGRAM_AGENT_TIMEOUT_MS, 120_000)),
      agentTokenTtlSeconds: Math.max(30, int(env.AGENT_CORE_TELEGRAM_AGENT_TOKEN_TTL_SECONDS, 300)),
      enabled: Boolean(env.AGENT_CORE_TELEGRAM_BOT_TOKEN),
    },
    media: {
      bucket: env.S3_BUCKET ?? '',
      region: env.S3_REGION || 'us-east-1',
      endpoint: env.S3_ENDPOINT ?? '',
      forcePathStyle: bool(env.S3_FORCE_PATH_STYLE, false),
      publicBaseUrl: (env.S3_PUBLIC_BASE_URL ?? '').replace(/\/+$/, ''),
      keyPrefix: (env.S3_KEY_PREFIX?.trim() || env.AGENT_CORE_ENV?.trim() || 'local').toLowerCase(),
      maxBytes: Math.max(1, int(env.MEDIA_MAX_BYTES, 10 * 1024 * 1024)),
      presignTtlSeconds: Math.max(1, int(env.MEDIA_PRESIGN_TTL_SECONDS, 300)),
      pendingExpiryMinutes: Math.max(1, int(env.MEDIA_PENDING_EXPIRY_MINUTES, 30)),
      cleanupIntervalSeconds: Math.max(0, int(env.MEDIA_CLEANUP_INTERVAL_SECONDS, 300)),
      deletedRetentionDays: Math.max(0, int(env.MEDIA_DELETED_RETENTION_DAYS, 7)),
      allowedMime: (env.MEDIA_ALLOWED_MIME || 'image/jpeg,image/png,image/webp').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean),
    },
    documents: {
      maxBytes: Math.max(1, int(env.DOCUMENTS_MAX_BYTES, 25 * 1024 * 1024)),
      allowedMime: (env.DOCUMENTS_ALLOWED_MIME || DEFAULT_DOCUMENT_MIME).split(',').map((m) => m.trim().toLowerCase()).filter(Boolean),
      maxUncompressedBytes: Math.max(1, int(env.DOCUMENTS_MAX_UNCOMPRESSED_BYTES, 200 * 1024 * 1024)),
      maxZipEntries: Math.max(1, int(env.DOCUMENTS_MAX_ZIP_ENTRIES, 10_000)),
      deletedRetentionDays: Math.max(0, int(env.DOCUMENTS_DELETED_RETENTION_DAYS, 30)),
      jobLeaseSeconds: Math.max(1, int(env.DOCUMENTS_JOB_LEASE_SECONDS, 900)),
      jobMaxAttempts: Math.max(1, int(env.DOCUMENTS_JOB_MAX_ATTEMPTS, 5)),
      internalPresignTtlSeconds: Math.max(1, int(env.DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS, 900)),
      quota: {
        maxDocuments: Math.max(1, int(env.DOCUMENTS_QUOTA_MAX_DOCUMENTS, 2000)),
        maxBytes: Math.max(1, int(env.DOCUMENTS_QUOTA_MAX_BYTES, 2 * 1024 * 1024 * 1024)),
        maxUploadsPerDay: Math.max(1, int(env.DOCUMENTS_QUOTA_MAX_UPLOADS_PER_DAY, 200)),
      },
    },
    exposeInternalDocs: bool(env.AGENT_CORE_EXPOSE_INTERNAL_DOCS, appEnv === 'local'),
    webBaseUrl: (env.AGENT_CORE_WEB_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    agent: {
      url: (env.AGENT_URL ?? '').replace(/\/+$/, ''),
      retryAttempts: Math.max(1, int(env.AGENT_CORE_AGENT_CLEANUP_RETRIES, 3)),
      retryBaseMs: int(env.AGENT_CORE_AGENT_CLEANUP_BACKOFF_MS, 200),
      timeoutMs: int(env.AGENT_CORE_AGENT_TIMEOUT_MS, 5000),
      reconcileIntervalSeconds: int(env.AGENT_CORE_AGENT_CLEANUP_RECONCILE_SECONDS, 60),
    },
    jwt: {
      secret,
      algorithm: 'HS256',
      accessTtlMinutes: int(env.AGENT_CORE_ACCESS_TOKEN_TTL_MINUTES, 15),
      refreshTtlDays: int(env.AGENT_CORE_REFRESH_TOKEN_TTL_DAYS, 7),
    },
    cookies: {
      secure: bool(env.AGENT_CORE_COOKIE_SECURE, false),
      sameSite: sameSite as SameSite,
      domain: env.AGENT_CORE_COOKIE_DOMAIN || undefined,
      accessName: env.AGENT_CORE_ACCESS_COOKIE_NAME || 'agent_core_access_token',
      refreshName: env.AGENT_CORE_REFRESH_COOKIE_NAME || 'agent_core_refresh_token',
      sessionName: env.AGENT_CORE_SESSION_COOKIE_NAME || 'agent_core_session',
    },
    rateLimit: {
      attempts: int(env.AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS, 10),
      windowSeconds: int(env.AGENT_CORE_AUTH_RATE_LIMIT_WINDOW_SECONDS, 60),
    },
  };
}
