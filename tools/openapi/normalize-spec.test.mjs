import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { normalizeSpec } from "./normalize-spec.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "normalize-spec.mjs");
const root = path.resolve(here, "../..");
const specs = [
  "packages/app-api-client/openapi/app.json",
  "packages/agent-api-client/openapi/agent.json",
  "packages/app-api-client-py/openapi/app-internal.json",
];

const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), "norm-spec-"));
const run = (args, input) =>
  spawnSync(process.execPath, [script, ...args], { input, encoding: "utf8" });
const sample = '{"openapi":"3.1.0","info":{"title":"x","v":1.0},"b":[3,1,2],"a":{}}';

test("normaliza formato conservando orden de claves y arrays", () => {
  const out = normalizeSpec(sample);
  assert.equal(
    out,
    '{\n  "openapi": "3.1.0",\n  "info": {\n    "title": "x",\n    "v": 1.0\n  },\n  "b": [\n    3,\n    1,\n    2\n  ],\n  "a": {}\n}\n',
  );
});

test("es idempotente", () => {
  const once = normalizeSpec(sample);
  assert.equal(normalizeSpec(once), once);
});

test("specs versionados reales salen idénticos", () => {
  for (const rel of specs) {
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(normalizeSpec(text), text, rel);
  }
});

test("rechaza JSON inválido y no-OpenAPI 3.x", () => {
  assert.throws(() => normalizeSpec("{nope"));
  assert.throws(() => normalizeSpec('{"swagger":"2.0"}'));
  assert.throws(() => normalizeSpec('{"openapi":"2.0"}'));
  assert.throws(() => normalizeSpec("[]"));
});

test("spec inválido no sobrescribe la salida y sale != 0", () => {
  const d = tmpdir();
  const out = path.join(d, "out.json");
  const inp = path.join(d, "in.json");
  fs.writeFileSync(out, "ORIGINAL");
  fs.writeFileSync(inp, '{"openapi":"2.0"}');
  const r = run(["--in", inp, "--out", out]);
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(out, "utf8"), "ORIGINAL");
});

test("no toca el archivo si el contenido no cambió", () => {
  const d = tmpdir();
  const out = path.join(d, "out.json");
  fs.writeFileSync(out, normalizeSpec(sample));
  const old = new Date(2020, 0, 1);
  fs.utimesSync(out, old, old);
  const r = run(["--in", "-", "--out", out], sample);
  assert.equal(r.status, 0);
  assert.equal(fs.statSync(out).mtimeMs, old.getTime());
});

test("lee de stdin, escribe y no deja tmp", () => {
  const d = tmpdir();
  const out = path.join(d, "out.json");
  const r = run(["--in", "-", "--out", out], sample);
  assert.equal(r.status, 0);
  assert.equal(fs.readFileSync(out, "utf8"), normalizeSpec(sample));
  assert.deepEqual(fs.readdirSync(d), ["out.json"]);
});
