#!/usr/bin/env node
/**
 * Orquesta la regeneracion de specs + clientes por app (KAN-61).
 *
 * Uso: node tools/openapi/generate-clients.mjs --app api|agent [--source live|offline]
 *
 *  - live (default): descarga el spec del servicio en ejecucion, lo normaliza (KAN-58) y lo escribe de
 *    forma atomica. Si el servicio no responde o devuelve un spec invalido NO se toca ningun archivo
 *    (todos los specs se descargan y validan antes de escribir el primero).
 *  - offline: usa los targets Nx existentes (api:openapi, api:openapi-internal, agent:openapi), que
 *    escriben el spec sin servicio.
 *  Despues corre `generate` de los clientes afectados.
 *
 * Variables: API_URL (http://localhost:8100), AGENT_URL (http://localhost:8200), AGENT_CORE_SERVICE_TOKEN.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { normalizeSpec, writeIfChanged } from "./normalize-spec.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Definicion por app: specs vivos, targets offline y clientes a generar. */
export function appConfig(app, env = process.env) {
  if (app === "api") {
    const base = (env.API_URL || "http://localhost:8100").replace(/\/+$/, "");
    return {
      dev: "pnpm nx dev api",
      specs: [
        { url: `${base}/api/docs-json`, out: "packages/app-api-client/openapi/app.json" },
        {
          url: `${base}/api/docs-internal-json`,
          out: "packages/app-api-client-py/openapi/app-internal.json",
          headers: { "X-Service-Token": env.AGENT_CORE_SERVICE_TOKEN ?? "" },
        },
      ],
      offline: ["api:openapi", "api:openapi-internal"],
      generate: ["app-api-client:generate", "app-api-client-py:generate"],
    };
  }
  if (app === "agent") {
    const base = (env.AGENT_URL || "http://localhost:8200").replace(/\/+$/, "");
    return {
      dev: "pnpm nx dev agent",
      specs: [{ url: `${base}/api/agent/openapi.json`, out: "packages/agent-api-client/openapi/agent.json" }],
      offline: ["agent:openapi"],
      generate: ["agent-api-client:generate"],
    };
  }
  throw new Error(`--app debe ser api|agent (recibido: ${app})`);
}

function nx(target) {
  const r = spawnSync("pnpm", ["nx", "run", target], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`fallo \`pnpm nx run ${target}\``);
}

/**
 * @param {{app:string, source?:string, env?:object, root?:string, fetchFn?:Function, runNx?:Function, log?:Function}} o
 * @returns {Promise<string[]>} specs escritos/actualizados (live)
 */
export async function generateClients({
  app,
  source = "live",
  env = process.env,
  root = ROOT,
  fetchFn = globalThis.fetch,
  runNx = nx,
  log = console.error,
}) {
  const cfg = appConfig(app, env);
  const written = [];
  if (source === "offline") {
    cfg.offline.forEach(runNx);
  } else if (source === "live") {
    // 1) descargar y normalizar todo en memoria; cualquier fallo aborta antes de escribir.
    const fetched = [];
    for (const spec of cfg.specs) {
      let res;
      try {
        res = await fetchFn(spec.url, { headers: spec.headers });
      } catch (e) {
        throw new Error(
          `No se pudo conectar con ${spec.url} (${e.cause?.code ?? e.message}). Arranca \`${cfg.dev}\` y reintenta, o usa --source=offline.`,
        );
      }
      if (!res.ok) {
        const hint =
          res.status === 404 || res.status === 401 || res.status === 403
            ? " (para /api/docs-internal-json define AGENT_CORE_SERVICE_TOKEN igual que el servicio y AGENT_CORE_EXPOSE_INTERNAL_DOCS=true)"
            : "";
        throw new Error(`${spec.url} respondio HTTP ${res.status}${hint}`);
      }
      try {
        fetched.push({ ...spec, content: normalizeSpec(await res.text()) });
      } catch (e) {
        throw new Error(`Spec invalido de ${spec.url}: ${e.message}`);
      }
    }
    // 2) escribir de forma atomica.
    for (const s of fetched) {
      const file = path.resolve(root, s.out);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const changed = writeIfChanged(file, s.content);
      log(`generate-clients: ${changed ? "actualizado" : "sin cambios"} ${s.out}`);
      if (changed) written.push(s.out);
    }
  } else {
    throw new Error(`--source debe ser live|offline (recibido: ${source})`);
  }
  cfg.generate.forEach(runNx);
  return written;
}

function parseArgs(argv) {
  const args = { source: "live" };
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(app|source)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`Argumento desconocido: ${argv[i]}`);
    args[m[1]] = m[2] ?? argv[++i];
  }
  if (!args.app) throw new Error("Uso: generate-clients.mjs --app api|agent [--source live|offline]");
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await generateClients(parseArgs(process.argv.slice(2)));
  } catch (e) {
    console.error(`generate-clients: ${e.message}`);
    process.exit(1);
  }
}
