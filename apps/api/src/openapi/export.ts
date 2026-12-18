/**
 * Exporta el spec OpenAPI a un archivo (determinista): arranca la app SIN escuchar en ningun puerto
 * y SIN conectar a Postgres. Uso: node -r @swc-node/register src/openapi/export.ts <salida.json> [--internal]
 * (--internal exporta el spec de /internal en lugar del publico)
 */
import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { buildInternalOpenApiDocument, buildOpenApiDocument } from './build-document';

async function main(): Promise<void> {
  const out = process.argv[2];
  const internal = process.argv.includes('--internal');
  if (!out) {
    console.error('Uso: export.ts <ruta-salida.json> [--internal]');
    process.exit(2);
  }
  const app = await NestFactory.create(AppModule.register({ connectDatabase: false }), { logger: false });
  configureApp(app);
  await app.init(); // no llama a listen()
  const document = internal ? buildInternalOpenApiDocument(app) : buildOpenApiDocument(app);
  const target = resolve(process.cwd(), out);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
  console.log(`OpenAPI escrito en ${target}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
