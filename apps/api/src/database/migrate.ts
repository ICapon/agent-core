import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './data-source';

/** Aplica todas las migraciones pendientes. Devuelve los nombres aplicados. */
export async function runMigrations(url: string): Promise<string[]> {
  const ds = new DataSource(buildDataSourceOptions(url));
  await ds.initialize();
  try {
    const applied = await ds.runMigrations({ transaction: 'each' });
    return applied.map((m) => m.name);
  } finally {
    await ds.destroy();
  }
}

/** Revierte la ultima migracion aplicada. Devuelve su nombre (o null si no habia). */
export async function revertLastMigration(url: string): Promise<string | null> {
  const ds = new DataSource(buildDataSourceOptions(url));
  await ds.initialize();
  try {
    const before = await ds.query(
      'SELECT name FROM "typeorm_migrations" ORDER BY id DESC LIMIT 1',
    ).catch(() => []);
    await ds.undoLastMigration({ transaction: 'each' });
    return before[0]?.name ?? null;
  } finally {
    await ds.destroy();
  }
}
