import { ExecutionContext, HttpException, INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { loadConfig } from '../config/configuration';
import { ServiceTokenGuard } from '../internal/service-token.guard';

export const INTERNAL_DOCS_JSON_PATH = '/api/docs-internal-json';

/**
 * Sirve el spec de /internal en vivo (GET /api/docs-internal-json) para generar el cliente Python en modo live.
 * Protegido con el MISMO ServiceTokenGuard que /internal/* (401 sin header, 403 token incorrecto o
 * AGENT_CORE_SERVICE_TOKEN vacio: falla cerrado). Solo se registra si config.exposeInternalDocs
 * (AGENT_CORE_EXPOSE_INTERNAL_DOCS, por defecto solo en AGENT_CORE_ENV=local); si no, la ruta no existe (404).
 *
 * Es una ruta express registrada a mano (no un controller de Nest), por lo que NO se documenta en Swagger y no
 * entra en app.json ni en app-internal.json. nginx la bloquea hacia fuera (404), igual que /internal.
 */
export function setupInternalDocsJson(app: INestApplication, build: () => OpenAPIObject): void {
  const config = loadConfig();
  const guard = new ServiceTokenGuard(config);
  let cached: OpenAPIObject | undefined;
  app.getHttpAdapter().get(INTERNAL_DOCS_JSON_PATH, (req: Request, res: Response) => {
    try {
      guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext);
    } catch (err) {
      if (err instanceof HttpException) {
        res.status(err.getStatus()).json({ detail: err.message });
        return;
      }
      throw err;
    }
    cached ??= build();
    res.json(cached);
  });
}
