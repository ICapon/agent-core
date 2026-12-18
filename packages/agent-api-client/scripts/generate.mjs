// Wrapper fino: la logica vive en tools/openapi/generate-ts-client.mjs (reutilizable).
//   node scripts/generate.mjs          genera src/generated
//   node scripts/generate.mjs --check  falla si src/generated difiere (drift)
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tool = join(root, '..', '..', 'tools', 'openapi', 'generate-ts-client.mjs');
const r = spawnSync(
  process.execPath,
  [tool, '--package-dir', root, '--spec', 'openapi/agent.json', ...process.argv.slice(2).filter((a) => a === '--check')],
  { stdio: 'inherit' },
);
process.exit(r.status ?? 1);
