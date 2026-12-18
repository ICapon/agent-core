import { Client } from 'pg';

const DEFAULT_URL = 'postgresql://agent_core:agent_core@localhost:5442/agent_core_api_test';

/** Crea la base de pruebas si no existe (el aplicado de migraciones lo hace cada spec que lo necesita). */
export async function ensureDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const dbName = target.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `No se pudo conectar a Postgres (${admin.host}). Levanta la BD con \`pnpm db:up\` (docker compose, puerto 5442). ${String(err)}`,
    );
  }
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    }
  } finally {
    await client.end();
  }
}

export default async function globalSetup(): Promise<void> {
  await ensureDatabase(process.env.API_TEST_DATABASE_URL ?? DEFAULT_URL);
  await ensureDatabase(process.env.API_TEST_MIGRATIONS_DATABASE_URL ?? DEFAULT_URL.replace('agent_core_api_test', 'agent_core_api_migrations_test'));
}
