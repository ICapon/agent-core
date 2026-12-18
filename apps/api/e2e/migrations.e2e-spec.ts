import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/data-source';
import { revertLastMigration, runMigrations } from '../src/database/migrate';

const URL =
  process.env.API_TEST_MIGRATIONS_DATABASE_URL ??
  'postgresql://agent_core:agent_core@localhost:5442/agent_core_api_migrations_test';

const BUSINESS_TABLES = [
  'organizations', 'users', 'memberships', 'invitations', 'refresh_tokens', 'audit_logs', 'business_memories',
  'pending_agent_cleanups', 'media_assets', 'media_usages', 'documents', 'jobs',
  'telegram_link_tokens', 'telegram_links', 'telegram_processed_updates',
  'meta_data_deletion_requests', 'meta_connections', 'meta_assets', 'meta_oauth_states', 'meta_posts', 'meta_comment_replies',
];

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

  it('aplica las migraciones (baseline unica) y crea todas las tablas de negocio', async () => {
    const applied = await runMigrations(URL);
    expect(applied).toHaveLength(1);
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

  it('revierte la migracion y deja la base sin tablas de negocio', async () => {
    expect(await revertLastMigration(URL)).toMatch(/InitialSchema/);
    await withDs(async (ds) => {
      const present = await tables(ds);
      for (const t of BUSINESS_TABLES) expect(present).not.toContain(t);
      const enums = await ds.query("SELECT typname FROM pg_type WHERE typtype = 'e'");
      expect(enums).toEqual([]);
    });
  });

  it('se puede volver a aplicar tras revertir', async () => {
    expect(await runMigrations(URL)).toHaveLength(1);
  });
});
