import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';

/** Normaliza todos los errores al formato `{ detail }` del contrato (compatible con el original FastAPI). */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      let detail: unknown = exception.message;
      if (typeof body === 'string') {
        detail = body;
      } else if (body && typeof body === 'object' && 'message' in body) {
        detail = (body as { message: unknown }).message;
      }
      // `code` estructurado opcional (p. ej. 409 de /internal de documentos): token estable que evalua el cliente
      const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : undefined;
      // cuotas (KAN-324): `quota`, `limit` y `used` acompanan al `code`
      const extra = code && body && typeof body === 'object' && typeof (body as { quota?: unknown }).quota === 'string'
        ? { quota: (body as { quota: string }).quota, limit: (body as { limit?: unknown }).limit, used: (body as { used?: unknown }).used } : {};
      res.status(exception.getStatus()).json(code ? { detail, code, ...extra } : { detail });
      return;
    }
    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ detail: 'Error interno del servidor' });
  }
}
