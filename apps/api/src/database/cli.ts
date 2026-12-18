/* CLI de migraciones: `node -r @swc-node/register src/database/cli.ts <run|revert>`. Usa DATABASE_URL. */
import { loadConfig } from '../config/configuration';
import { revertLastMigration, runMigrations } from './migrate';

async function main(): Promise<void> {
  const command = process.argv[2];
  const { databaseUrl } = loadConfig();
  if (command === 'run') {
    const applied = await runMigrations(databaseUrl);
    console.log(applied.length ? `Aplicadas: ${applied.join(', ')}` : 'Sin migraciones pendientes.');
  } else if (command === 'revert') {
    const reverted = await revertLastMigration(databaseUrl);
    console.log(reverted ? `Revertida: ${reverted}` : 'No habia migraciones para revertir.');
  } else {
    console.error('Uso: cli.ts <run|revert>');
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
