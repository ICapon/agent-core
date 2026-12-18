import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/data-source';
import { revertLastMigration, runMigrations } from '../src/database/migrate';

const URL =
  process.env.API_TEST_MIGRATIONS_DATABASE_URL ??
  'postgresql://agent_core:agent_core@localhost:5442/agent_core_api_migrations_test';

const BUSINESS_TABLES = [
  'jobs',
  'meta_data_deletion_requests',
  'meta_connections',
  'meta_assets',
  'meta_oauth_states',
  'meta_posts',
  'meta_comment_replies',
  'organizations',
  'users',
  'memberships',
  'restaurants',
  'branches',
  'platform_accounts',
  'refresh_tokens',
  'categories',
  'products',
  'product_listings',
  'menu_versions',
  'menu_imports',
  'change_proposals',
  'change_items',
  'audit_logs',
  'alerts',
  'business_memories',
  'orders',
  'order_items',
  'daily_reports',
  'pending_agent_cleanups',
  'invitations',
  'oauth_states',
  'uber_webhook_events',
  'external_orders',
  'uber_report_jobs',
  'uber_report_files',
  'uber_order_financials',
  'uber_order_item_sales',
  'uber_payouts',
  'uber_discrepancies',
  'uber_store_downtime',
  'uber_order_errors',
  'uber_order_history',
  'uber_reviews',
  'uber_item_reviews',
  'finance_categories',
  'finance_payment_methods',
  'finance_counterparties',
  'finance_entries',
  'finance_entry_drafts',
  'finance_audit_log',
  'finance_settings',
  'media_assets',
  'media_usages',
  'documents',
  'telegram_link_tokens',
  'telegram_links',
  'telegram_processed_updates',
];

/** Migraciones posteriores a snapshots de menu, en orden de aplicacion (las revierte el test de revert). */
const NEWER_MIGRATIONS = ['UberReportJobs', 'UberFinancials', 'UberReconciliation', 'UberOperational', 'FinanceLedger', 'MediaAssets', 'MediaUsages', 'FinanceEntryReceipt', 'MediaDocumentKinds', 'Documents', 'Telegram', 'Jobs', 'MetaDataDeletion', 'MetaConnections', 'MetaOauthStateBinding', 'MetaPosts', 'MetaPostsMedia', 'MetaCommentReplies'];
const TOTAL = 7 + NEWER_MIGRATIONS.length;

async function withDs<T>(fn: (ds: DataSource) => Promise<T>): Promise<T> {
  const ds = new DataSource(buildDataSourceOptions(URL));
  await ds.initialize();
  try {
    return await fn(ds);
  } finally {
    await ds.destroy();
  }
}

const tables = (ds: DataSource): Promise<string[]> =>
  ds
    .query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")
    .then((rows: { table_name: string }[]) => rows.map((r) => r.table_name));

describe('migraciones TypeORM (Postgres real)', () => {
  beforeAll(async () => {
    await withDs(async (ds) => {
      await ds.query('DROP SCHEMA public CASCADE');
      await ds.query('CREATE SCHEMA public');
    });
  });

  it('aplica las migraciones (inicial + pending_agent_cleanups + archivado + invitations + plataformas + webhooks de Uber + snapshots de menu) y crea todas las tablas de negocio', async () => {
    const applied = await runMigrations(URL);
    expect(applied).toHaveLength(TOTAL);
    await withDs(async (ds) => {
      const present = await tables(ds);
      for (const t of BUSINESS_TABLES) expect(present).toContain(t);
      expect(present).toContain('typeorm_migrations');
    });
  });

  it('es idempotente: volver a correr no aplica nada', async () => {
    expect(await runMigrations(URL)).toEqual([]);
  });

  it('el esquema coincide con las entidades (sin diff pendiente)', async () => {
    await withDs(async (ds) => {
      const sql = await ds.driver.createSchemaBuilder().log();
      expect(sql.upQueries.map((q) => q.query)).toEqual([]);
    });
  });

  it('mantiene las restricciones del modelo original (email en minusculas, unico)', async () => {
    await withDs(async (ds) => {
      await expect(
        ds.query("INSERT INTO users (email, password_hash) VALUES ('Mixed@Example.com', 'x')"),
      ).rejects.toThrow(/email_lowercase/);
      await ds.query("INSERT INTO users (email, password_hash) VALUES ('ok@example.com', 'x')");
      await expect(
        ds.query("INSERT INTO users (email, password_hash) VALUES ('ok@example.com', 'x')"),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it('invitations: restricciones (no owner, email minusculas, un pending por org+email, token unico)', async () => {
    await withDs(async (ds) => {
      const [{ id: userId }] = await ds.query('SELECT id FROM users LIMIT 1');
      const [{ id: orgId }] = await ds.query("INSERT INTO organizations (name) VALUES ('Org') RETURNING id");
      const ins = (email: string, role: string, hash: string, status = 'pending') =>
        ds.query(
          "INSERT INTO invitations (organization_id, email, role, token_hash, invited_by, status, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + interval '7 days')",
          [orgId, email, role, hash, userId, status],
        );
      await expect(ins('a@x.com', 'owner', 'h0')).rejects.toThrow(/role_not_owner/);
      await expect(ins('A@x.com', 'viewer', 'h1')).rejects.toThrow(/email_lowercase/);
      await ins('a@x.com', 'viewer', 'h2');
      await expect(ins('a@x.com', 'admin', 'h3')).rejects.toThrow(/duplicate key/);
      await expect(ins('b@x.com', 'admin', 'h2')).rejects.toThrow(/duplicate key/);
      await ins('a@x.com', 'viewer', 'h4', 'revoked'); // sin pending: permitido
      await ds.query('DELETE FROM organizations WHERE id = $1', [orgId]);
      expect(await ds.query('SELECT 1 FROM invitations')).toEqual([]); // cascade
    });
  });

  it('plataformas: una tienda solo en una sucursal; oauth_states con hash unico y cascada', async () => {
    await withDs(async (ds) => {
      const [{ id: userId }] = await ds.query('SELECT id FROM users LIMIT 1');
      const [{ id: orgId }] = await ds.query("INSERT INTO organizations (name) VALUES ('OrgP') RETURNING id");
      const [{ id: restId }] = await ds.query("INSERT INTO restaurants (organization_id, name) VALUES ($1,'R') RETURNING id", [orgId]);
      const mk = async (n: string) => (await ds.query("INSERT INTO branches (restaurant_id, name) VALUES ($1,$2) RETURNING id", [restId, n]))[0].id as string;
      const [b1, b2] = [await mk('B1'), await mk('B2')];
      const acc = (branch: string, store: string | null) =>
        ds.query("INSERT INTO platform_accounts (branch_id, platform, external_store_id) VALUES ($1,'uber_eats',$2)", [branch, store]);
      await acc(b1, 'store-1');
      await expect(acc(b2, 'store-1')).rejects.toThrow(/UQ_platform_accounts_platform_store/);
      await acc(b2, null); // sin tienda aun: permitido (varias pendientes)
      const st = (hash: string) =>
        ds.query("INSERT INTO oauth_states (state_hash, user_id, branch_id, platform, expires_at) VALUES ($1,$2,$3,'uber_eats', now() + interval '10 minutes')", [hash, userId, b1]);
      await st('h1');
      await expect(st('h1')).rejects.toThrow(/duplicate key/);
      await ds.query('DELETE FROM organizations WHERE id = $1', [orgId]);
      expect(await ds.query("SELECT 1 FROM oauth_states WHERE state_hash = 'h1'")).toEqual([]); // cascade
    });
  });

  it('revierte la migracion y deja la base sin tablas de negocio', async () => {
    for (const name of [...NEWER_MIGRATIONS].reverse()) expect(await revertLastMigration(URL)).toMatch(new RegExp(name));
    expect(await revertLastMigration(URL)).toMatch(/MenuSnapshots/);
    await withDs(async (ds) => {
      const cols = await ds.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'menu_versions'");
      expect(cols.map((c: { column_name: string }) => c.column_name)).not.toContain('content_hash');
    });
    expect(await revertLastMigration(URL)).toMatch(/UberWebhooks/);
    await withDs(async (ds) => {
      expect(await tables(ds)).not.toContain('uber_webhook_events');
      expect(await tables(ds)).not.toContain('external_orders');
    });
    expect(await revertLastMigration(URL)).toMatch(/PlatformConnections/);
    await withDs(async (ds) => {
      expect(await tables(ds)).not.toContain('oauth_states');
    });
    expect(await revertLastMigration(URL)).toMatch(/Invitations/);
    await withDs(async (ds) => {
      expect(await tables(ds)).not.toContain('invitations');
      expect(await ds.query("SELECT 1 FROM pg_type WHERE typname = 'invitation_status'")).toEqual([]);
    });
    expect(await revertLastMigration(URL)).toMatch(/ArchiveOrgsAndRestaurants/);
    expect(await revertLastMigration(URL)).toMatch(/PendingAgentCleanups/);
    const reverted = await revertLastMigration(URL);
    expect(reverted).toMatch(/InitialSchema/);
    await withDs(async (ds) => {
      const present = await tables(ds);
      for (const t of BUSINESS_TABLES) expect(present).not.toContain(t);
      const enums = await ds.query("SELECT typname FROM pg_type WHERE typtype = 'e'");
      expect(enums).toEqual([]);
    });
  });

  it('se puede volver a aplicar tras revertir', async () => {
    expect(await runMigrations(URL)).toHaveLength(TOTAL);
  });
});
