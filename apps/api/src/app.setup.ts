import { INestApplication, UnprocessableEntityException, ValidationError, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { HttpExceptionFilter } from './common/http-exception.filter';

export const GLOBAL_PREFIX = 'api/v1';
/** Rutas servicio a servicio: SIN prefijo /api/v1 (nginx las bloquea hacia fuera). */
export const INTERNAL_PREFIX = 'internal';

function flatten(errors: ValidationError[]): string[] {
  return errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...flatten(e.children ?? []),
  ]);
}

/** Configuracion HTTP comun a main.ts, los tests e2e y la exportacion OpenAPI. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(GLOBAL_PREFIX, { exclude: [`${INTERNAL_PREFIX}/{*path}`] });
  app.use(cookieParser());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      // 422 como el contrato original (FastAPI), no 400.
      exceptionFactory: (errors) => new UnprocessableEntityException(flatten(errors)),
    }),
  );
}
