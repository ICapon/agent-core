import { loadConfig } from './configuration';

describe('loadConfig', () => {
  it('usa defaults locales', () => {
    const cfg = loadConfig({});
    expect(cfg.port).toBe(8100);
    expect(cfg.jwt.algorithm).toBe('HS256');
    expect(cfg.jwt.accessTtlMinutes).toBe(15);
    expect(cfg.cookies.accessName).toBe('agent_core_access_token');
    expect(cfg.cookies.sameSite).toBe('lax');
  });

  it('lee AGENT_CORE_JWT_SECRET (mismo secreto que valida el agente)', () => {
    expect(loadConfig({ AGENT_CORE_JWT_SECRET: 'x'.repeat(40) }).jwt.secret).toBe('x'.repeat(40));
  });

  it('exige secreto fuerte fuera de local', () => {
    expect(() => loadConfig({ AGENT_CORE_ENV: 'production', AGENT_CORE_JWT_SECRET: 'change-me' })).toThrow();
    expect(() => loadConfig({ AGENT_CORE_ENV: 'production', AGENT_CORE_JWT_SECRET: 'short' })).toThrow();
    expect(() => loadConfig({ AGENT_CORE_ENV: 'production', AGENT_CORE_JWT_SECRET: 'y'.repeat(32) })).not.toThrow();
  });

  it('rechaza samesite invalido', () => {
    expect(() => loadConfig({ AGENT_CORE_COOKIE_SAMESITE: 'weird' })).toThrow();
  });

  it('claves de cifrado de credenciales: opcionales, versionadas y validadas', () => {
    const k = Buffer.alloc(32, 1).toString('base64');
    const k2 = Buffer.alloc(32, 2).toString('base64');
    expect(loadConfig({}).credentials).toEqual({ currentVersion: 1, keys: {} });
    const cfg = loadConfig({ AGENT_CORE_CREDENTIALS_KEY: k2, AGENT_CORE_CREDENTIALS_KEY_VERSION: '2', AGENT_CORE_CREDENTIALS_OLD_KEYS: `1:${k}` });
    expect(cfg.credentials).toEqual({ currentVersion: 2, keys: { 1: k, 2: k2 } });
    expect(() => loadConfig({ AGENT_CORE_CREDENTIALS_KEY: 'corta' })).toThrow('32 bytes');
    expect(() => loadConfig({ AGENT_CORE_CREDENTIALS_OLD_KEYS: 'sin-version' })).toThrow();
  });
});

describe('loadConfig.exposeInternalDocs', () => {
  it('por defecto solo en local; AGENT_CORE_EXPOSE_INTERNAL_DOCS lo fuerza', () => {
    const prod = { AGENT_CORE_ENV: 'production', AGENT_CORE_JWT_SECRET: 'y'.repeat(32) };
    expect(loadConfig({}).exposeInternalDocs).toBe(true);
    expect(loadConfig(prod).exposeInternalDocs).toBe(false);
    expect(loadConfig({ ...prod, AGENT_CORE_EXPOSE_INTERNAL_DOCS: 'true' }).exposeInternalDocs).toBe(true);
    expect(loadConfig({ AGENT_CORE_EXPOSE_INTERNAL_DOCS: 'false' }).exposeInternalDocs).toBe(false);
  });

  it('telegram: disabled without a token; username loses the @ and publicUrl its trailing slash', () => {
    expect(loadConfig({}).telegram).toEqual({ botToken: '', botUsername: '', webhookSecret: '', publicUrl: '', linkTokenTtlMinutes: 10, agentTimeoutMs: 120000, agentTokenTtlSeconds: 300, enabled: false });
    expect(loadConfig({ AGENT_CORE_TELEGRAM_BOT_TOKEN: 't', AGENT_CORE_TELEGRAM_BOT_USERNAME: '@bot', AGENT_CORE_TELEGRAM_PUBLIC_URL: 'https://x.test/', AGENT_CORE_TELEGRAM_WEBHOOK_SECRET: 's' }).telegram)
      .toEqual({ botToken: 't', botUsername: 'bot', webhookSecret: 's', publicUrl: 'https://x.test', linkTokenTtlMinutes: 10, agentTimeoutMs: 120000, agentTokenTtlSeconds: 300, enabled: true });
  });

  it('uberEats: sandbox por defecto, sin credenciales (deshabilitado) y production solo si se pide', () => {
    expect(loadConfig({}).uberEats).toEqual({
      environment: 'sandbox', clientId: '', clientSecret: '', redirectUri: '',
      menuSync: { intervalSeconds: 900 },
      reports: {
        scope: 'eats.report', intervalSeconds: 900, runHourUtc: 8, resyncDays: 5, initialLookbackDays: 7,
        maxJobAttempts: 5, maxJobAgeHours: 36, fileRetentionDays: 30, includeOperational: false,
      },
      webhook: { signingKey: '', workerIntervalSeconds: 5, retentionDays: 14, maxAttempts: 5 },
    });
    const cfg = loadConfig({ AGENT_CORE_UBER_ENV: 'production', AGENT_CORE_UBER_CLIENT_ID: 'id', AGENT_CORE_UBER_CLIENT_SECRET: 's', AGENT_CORE_UBER_REDIRECT_URI: 'https://x/cb' });
    expect(cfg.uberEats).toMatchObject({ environment: 'production', clientId: 'id', clientSecret: 's', redirectUri: 'https://x/cb' });
    expect(loadConfig({ AGENT_CORE_UBER_CLIENT_SECRET: 's' }).uberEats.webhook.signingKey).toBe('s'); // fallback
    expect(loadConfig({ AGENT_CORE_UBER_CLIENT_SECRET: 's', AGENT_CORE_UBER_WEBHOOK_SIGNING_KEY: 'k' }).uberEats.webhook.signingKey).toBe('k');
    expect(loadConfig({ AGENT_CORE_UBER_WEBHOOK_WORKER_INTERVAL_SECONDS: '0', AGENT_CORE_UBER_WEBHOOK_MAX_ATTEMPTS: '3' }).uberEats.webhook)
      .toMatchObject({ workerIntervalSeconds: 0, maxAttempts: 3 });
    expect(loadConfig({ AGENT_CORE_UBER_MENU_SYNC_INTERVAL_SECONDS: '0' }).uberEats.menuSync.intervalSeconds).toBe(0);
    expect(loadConfig({ AGENT_CORE_UBER_MENU_SYNC_INTERVAL_SECONDS: '60' }).uberEats.menuSync.intervalSeconds).toBe(60);
    expect(loadConfig({ AGENT_CORE_UBER_ENV: 'otro' }).uberEats.environment).toBe('sandbox');
  });

  it('S3 key prefix: S3_KEY_PREFIX, falling back to AGENT_CORE_ENV, then local', () => {
    expect(loadConfig({}).media.keyPrefix).toBe('local');
    expect(loadConfig({ AGENT_CORE_ENV: 'Staging', AGENT_CORE_JWT_SECRET: 'x'.repeat(32) }).media.keyPrefix).toBe('staging');
    expect(loadConfig({ AGENT_CORE_ENV: 'local', S3_KEY_PREFIX: ' Agent Core-Dev ' }).media.keyPrefix).toBe('agent-core-dev');
  });
});
