import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadConfig } from './config/configuration';
import { setupSwaggerUi } from './openapi/build-document';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule.register(), { rawBody: true }); // rawBody: firma X-Uber-Signature
  configureApp(app);
  setupSwaggerUi(app);
  const { port, env } = loadConfig();
  if (env === 'local') {
    // Solo dev: web en :3100 (o `nx dev web`) llama directo a :8100 sin nginx, es cross-origin.
    // Tras nginx (:8080) es mismo origen y no hace falta. Fuera de local no se habilita.
    app.enableCors({
      origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
      credentials: true,
    });
  }
  await app.listen(port, '0.0.0.0');
  Logger.log(`App API escuchando en http://0.0.0.0:${port}/api/v1`);
}

void bootstrap();
