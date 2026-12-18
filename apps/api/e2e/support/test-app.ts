import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { runMigrations } from '../../src/database/migrate';
import { ensureDatabase } from './global-setup';

export interface TestApp {
  app: INestApplication;
  ds: DataSource;
  close(): Promise<void>;
}

/**
 * Base de datos EXCLUSIVA para un spec (nombre unico): para tests que ejecutan operaciones globales
 * (p. ej. `MediaService.purgeDeleted`) y no deben ver ni tocar filas de otras ejecuciones/specs.
 * Fija `process.env.DATABASE_URL` hasta que se llame a `drop()`; llamar antes de `createTestApp`.
 */
export async function useIsolatedDatabase(label: string): Promise<{ drop(): Promise<void> }> {
  const original = process.env.DATABASE_URL as string;
  const name = `agent_core_api_test_${label}_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const url = new URL(original);
  url.pathname = `/${name}`;
  await ensureDatabase(url.toString());
  process.env.DATABASE_URL = url.toString();
  return {
    drop: async () => {
      process.env.DATABASE_URL = original;
      const admin = new URL(original);
      admin.pathname = '/postgres';
      const client = new Client({ connectionString: admin.toString() });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}

/** App real (Postgres real, migraciones aplicadas) sin escuchar puerto: se usa con supertest. */
export async function createTestApp(overrides: Array<{ provide: unknown; useValue: unknown }> = []): Promise<TestApp> {
  await runMigrations(process.env.DATABASE_URL as string);
  let builder = Test.createTestingModule({ imports: [AppModule.register()] });
  for (const o of overrides) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  const ds = app.get(DataSource);
  return {
    app,
    ds,
    close: async () => {
      await app.close();
    },
  };
}

/** Lee el valor de una cookie desde los headers `set-cookie` de una respuesta supertest. */
export function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [];
}

export function cookieValue(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const line = setCookies(res).find((c) => c.startsWith(`${name}=`));
  if (!line) return undefined;
  const value = line.slice(name.length + 1).split(';')[0];
  return value === '' ? undefined : value;
}

export function cookieLine(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}

/**
 * Verifica un JWT HS256 con node:crypto, igual que lo hace el agente (PyJWT):
 * firma con el secreto compartido y devuelve los claims.
 */
export function verifyHs256(token: string, secret: string): Record<string, unknown> {
  const [h, p, s] = token.split('.');
  const expected = createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  if (expected !== s) throw new Error('firma invalida');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  if (header.alg !== 'HS256') throw new Error('alg inesperado');
  return JSON.parse(Buffer.from(p, 'base64url').toString());
}
