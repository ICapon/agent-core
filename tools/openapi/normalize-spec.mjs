#!/usr/bin/env node
/**
 * Normaliza un spec OpenAPI 3.x descargado del servicio vivo para que coincida
 * byte a byte con el que producen los exports offline (KAN-58).
 *
 * Uso: node tools/openapi/normalize-spec.mjs --in <spec.json|-> --out <spec.json>
 *
 * DECISION DE DISEÑO (orden de claves): NO se ordenan las claves. Se verificó
 * que ordenar alfabéticamente genera diff contra los specs versionados
 * (app.json, agent.json, app-internal.json), que conservan el orden de
 * inserción de NestJS / FastAPI. Para que normalizar sea idempotente y sin diff
 * se conserva el orden de inserción y solo se normaliza el formato: indent 2,
 * "\n" final.
 *
 * DECISION (literales): el reformateo trabaja sobre el texto, sin pasar por
 * JSON.parse/stringify, para conservar tal cual los literales de números y
 * strings. Motivo: Python serializa floats como `0.0` y JSON.stringify los
 * emitiría como `0` (agent.json lo contiene), rompiendo la igualdad byte a byte.
 *
 * Escritura atómica (tmp + rename); si el contenido no cambia, no se toca el
 * archivo; si el spec es inválido, sale con código != 0 sin tocar la salida.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WS = new Set([" ", "\t", "\n", "\r"]);

/** Reformatea texto JSON ya validado: indent 2, orden y literales intactos. */
function reformat(text) {
  let out = "";
  let depth = 0;
  let i = 0;
  const n = text.length;
  const nl = () => "\n" + "  ".repeat(depth);
  const skipWs = () => {
    while (i < n && WS.has(text[i])) i++;
  };
  while (i < n) {
    const c = text[i];
    if (WS.has(c)) {
      i++;
    } else if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "{" || c === "[") {
      i++;
      skipWs();
      if (text[i] === (c === "{" ? "}" : "]")) {
        out += c + text[i];
        i++;
      } else {
        depth++;
        out += c + nl();
      }
    } else if (c === "}" || c === "]") {
      depth--;
      out += nl() + c;
      i++;
    } else if (c === ",") {
      out += "," + nl();
      i++;
    } else if (c === ":") {
      out += ": ";
      i++;
    } else {
      let j = i;
      while (j < n && !WS.has(text[j]) && !",:]}".includes(text[j])) j++;
      out += text.slice(i, j);
      i = j;
    }
  }
  return out + "\n";
}

/**
 * Valida y normaliza el texto de un spec OpenAPI 3.x.
 * @param {string} text
 * @returns {string} JSON normalizado (indent 2, "\n" final)
 * @throws {Error} si no es JSON o no es OpenAPI 3.x
 */
export function normalizeSpec(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`JSON invalido: ${e.message}`);
  }
  if (
    doc === null ||
    typeof doc !== "object" ||
    Array.isArray(doc) ||
    typeof doc.openapi !== "string" ||
    !doc.openapi.startsWith("3.")
  ) {
    throw new Error('No es un spec OpenAPI 3.x (falta "openapi": "3.x")');
  }
  return reformat(text);
}

/** Escribe de forma atómica; devuelve false si no hubo cambios. */
export function writeIfChanged(file, content) {
  try {
    if (fs.readFileSync(file, "utf8") === content) return false;
  } catch {
    /* no existe: se escribe */
  }
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  return true;
}

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k += 2) {
    if (argv[k] === "--in") args.in = argv[k + 1];
    else if (argv[k] === "--out") args.out = argv[k + 1];
    else throw new Error(`Argumento desconocido: ${argv[k]}`);
  }
  if (!args.in || !args.out) throw new Error("Uso: normalize-spec.mjs --in <spec.json|-> --out <spec.json>");
  return args;
}

function main() {
  try {
    const { in: input, out } = parseArgs(process.argv.slice(2));
    const text = fs.readFileSync(input === "-" ? 0 : input, "utf8");
    const changed = writeIfChanged(out, normalizeSpec(text));
    console.error(changed ? `normalize-spec: escrito ${out}` : `normalize-spec: sin cambios ${out}`);
  } catch (e) {
    console.error(`normalize-spec: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
