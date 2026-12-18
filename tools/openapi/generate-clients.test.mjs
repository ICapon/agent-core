import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateClients, appConfig } from "./generate-clients.mjs";

const SPEC = '{"openapi":"3.0.0","info":{"title":"t","version":"1"},"paths":{},"x":0.0}';
const mkRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "genclients-"));
const ok = (body) => async () => ({ ok: true, status: 200, text: async () => body });

test("offline: solo invoca los targets nx (offline + generate)", async () => {
  const calls = [];
  await generateClients({ app: "api", source: "offline", runNx: (t) => calls.push(t), root: mkRoot() });
  assert.deepEqual(calls, ["api:openapi", "api:openapi-internal", "app-api-client:generate", "app-api-client-py:generate"]);
  const agent = [];
  await generateClients({ app: "agent", source: "offline", runNx: (t) => agent.push(t), root: mkRoot() });
  assert.deepEqual(agent, ["agent:openapi", "agent-api-client:generate"]);
});

test("live: normaliza, escribe, envia token y es idempotente", async () => {
  const root = mkRoot();
  const seen = [];
  const fetchFn = async (url, init) => (seen.push([url, init.headers]), ok(SPEC)());
  const env = { API_URL: "http://x:1/", AGENT_CORE_SERVICE_TOKEN: "tok" };
  const calls = [];
  const w = await generateClients({ app: "api", env, root, fetchFn, runNx: (t) => calls.push(t), log: () => {} });
  assert.equal(w.length, 2);
  assert.equal(seen[0][0], "http://x:1/api/docs-json");
  assert.equal(seen[1][1]["X-Service-Token"], "tok");
  const out = fs.readFileSync(path.join(root, "packages/app-api-client/openapi/app.json"), "utf8");
  assert.ok(out.endsWith("}\n") && out.includes('"x": 0.0'));
  assert.equal(calls.length, 2);
  const again = await generateClients({ app: "api", env, root, fetchFn, runNx: () => {}, log: () => {} });
  assert.deepEqual(again, []);
});

test("live con servicio apagado: error claro y no toca archivos", async () => {
  const root = mkRoot();
  const file = path.join(root, "packages/agent-api-client/openapi/agent.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "ORIGINAL");
  const fetchFn = async () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  };
  let ran = false;
  await assert.rejects(
    generateClients({ app: "agent", root, fetchFn, runNx: () => (ran = true) }),
    /pnpm nx dev agent/,
  );
  assert.equal(fs.readFileSync(file, "utf8"), "ORIGINAL");
  assert.equal(ran, false);
});

test("live: si el 2o spec falla no se escribe ni el 1o", async () => {
  const root = mkRoot();
  let n = 0;
  const fetchFn = async () => (++n === 1 ? ok(SPEC)() : { ok: false, status: 404, text: async () => "" });
  await assert.rejects(generateClients({ app: "api", root, fetchFn, runNx: () => {} }), /HTTP 404/);
  assert.equal(fs.existsSync(path.join(root, "packages/app-api-client/openapi/app.json")), false);
});

test("live: spec invalido se rechaza; app/source invalidos", async () => {
  await assert.rejects(generateClients({ app: "agent", root: mkRoot(), fetchFn: ok("<html>"), runNx: () => {} }), /Spec invalido/);
  assert.throws(() => appConfig("web"), /--app/);
  await assert.rejects(generateClients({ app: "api", source: "x" }), /--source/);
});
