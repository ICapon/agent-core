import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AnalyticsInternalModule, AnalyticsModule } from '../analytics/analytics.module';
import { AuthModule } from '../auth/auth.module';
import { DOCUMENT_CATEGORIES, DOCUMENT_ERROR_CODES } from '../database/entities';
import { DocumentsInternalModule, DocumentsModule } from '../documents/documents.module';
import { FinanceInternalModule } from '../finance/finance-internal.module';
import { FinanceModule } from '../finance/finance.module';
import { HealthModule } from '../health/health.module';
import { InternalModule } from '../internal/internal.module';
import { InvitationsModule } from '../invitations/invitations.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { MetaInternalModule, MetaModule } from '../integrations/meta/meta.module';
import { TelegramModule } from '../integrations/telegram/telegram.module';
import { UberWebhookModule } from '../integrations/ubereats/webhook/uber-webhook.module';
import { MediaModule } from '../media/media.module';
import { MenuModule } from '../menu/menu.module';
import { PlatformsModule } from '../platforms/platforms.module';
import { RestaurantsModule } from '../restaurants/restaurants.module';
import { TenantsModule } from '../tenants/tenants.module';
import { loadConfig } from '../config/configuration';
import { setupInternalDocsJson } from './internal-docs';

export const DOCS_PATH = 'api/docs';

/** Documento OpenAPI de la App API. Determinista: sin fechas, hosts ni datos de entorno. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Agent Agent Core App API')
    .setDescription(
      'HTTP API de la aplicacion (NestJS): autenticacion por cookies HttpOnly y estado del servicio. ' +
        'El spec se regenera con `pnpm nx run api:generate-clients` (live; `--source=offline` sin servicios) en ' +
        'packages/app-api-client/openapi/app.json y de el se genera el cliente TypeScript. El agente (chat) tiene su propio spec.',
    )
    .setVersion('0.1.0')
    .addServer('/', 'Mismo origen (gateway nginx)')
    .addServer('http://localhost:8100', 'API local directa')
    .addTag('auth', 'Registro, sesion (cookies HttpOnly) y usuario actual')
    .addTag('tenants', 'Gestion de la organizacion (tenant), p.ej. borrado con limpieza de datos del agente')
    .addTag('organizations', 'Clientes (organizaciones) del usuario: alta, edicion y archivado')
    .addTag('restaurants', 'Restaurantes y sucursales: alta por wizard, edicion y archivado')
    .addTag('platforms', 'Conexion de plataformas de delivery por sucursal (Uber Eats): connect, callback, tiendas, activar, desconectar y estado')
    .addTag('menu', 'Menu de una sucursal como snapshot versionado de su plataforma (solo lectura y sincronizacion)')
    .addTag('finance', 'Contabilidad operativa por cliente: catalogos, movimientos de ingreso/egreso y parametros (roles: captura = owner/admin/approver/proposer, administracion = owner/admin)')
    .addTag('media', 'Biblioteca de imagenes por cliente (S3): subida multipart, listado, URL de acceso y borrado (owner/admin; approver/proposer solo comprobantes de finanzas)')
    .addTag('documents', 'Documentos por cliente (PDF, DOCX, XLSX, XLS, CSV, TXT): se suben por `media` (kinds de documento) y aqui se listan, corrigen, confirman, reclasifican y borran; el agente los clasifica e indexa (owner/admin todo; approver/proposer solo categorias no sensibles)')
    .addTag('analytics', 'Analiticas de ventas, comisiones, payouts e items de Uber Eats (desde reportes), con marca provisional/asentado')
    .addTag('health', 'Estado del servicio')
    .build();
  return SwaggerModule.createDocument(app, config, {
    include: [AuthModule, HealthModule, TenantsModule, OrganizationsModule, InvitationsModule, RestaurantsModule, PlatformsModule, MenuModule, FinanceModule, MediaModule, DocumentsModule, UberWebhookModule, TelegramModule, MetaModule, AnalyticsModule],
    operationIdFactory: (_controllerKey: string, methodKey: string) => methodKey,
  });
}

/** Sirve Swagger UI en /api/docs y el JSON en /api/docs-json. */
export function setupSwaggerUi(app: INestApplication): void {
  SwaggerModule.setup(DOCS_PATH, app, buildOpenApiDocument(app), {
    jsonDocumentUrl: `${DOCS_PATH}-json`,
    customSiteTitle: 'Agent Agent Core App API',
  });
  if (loadConfig().exposeInternalDocs) setupInternalDocsJson(app, () => buildInternalOpenApiDocument(app));
}

/**
 * Documento OpenAPI de los endpoints /internal (agente -> App API). Spec APARTE del publico: se exporta con
 * `pnpm nx run api:generate-clients` (o `api:openapi-internal` offline) en packages/app-api-client-py/openapi/app-internal.json.
 */
export function buildInternalOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Agent Agent Core App API (internal)')
    .setDescription(
      'Endpoints servicio a servicio que consume el agente (FastAPI). Sin prefijo /api/v1; nginx los bloquea hacia ' +
        'fuera. Autenticados con el header `X-Service-Token` (AGENT_CORE_SERVICE_TOKEN, falla cerrado). ' +
        'De este spec se genera packages/app-api-client-py.',
    )
    .setVersion('0.1.0')
    .addServer('http://api:8100', 'Red interna de docker compose')
    .addServer('http://localhost:8100', 'API local directa')
    .addApiKey(
      { type: 'apiKey', name: 'X-Service-Token', in: 'header', description: 'Token de servicio compartido (AGENT_CORE_SERVICE_TOKEN).' },
      'ServiceToken',
    )
    .addTag('internal', 'Consultas de negocio para el agente (tenants, restaurantes, membresias)')
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [InternalModule, MetaInternalModule, AnalyticsInternalModule, FinanceInternalModule, DocumentsInternalModule],
    operationIdFactory: (_controllerKey: string, methodKey: string) => methodKey,
  });
  return hoistNullableEnums(document);
}

/** Nombres de componente compartidos para los enums nullable conocidos (el resto: `<Schema><Propiedad>`). */
const SHARED_ENUM_NAMES = new Map<string, string>([
  [JSON.stringify([...DOCUMENT_CATEGORIES]), 'DocumentCategory'],
  [JSON.stringify([...DOCUMENT_ERROR_CODES]), 'DocumentErrorCode'],
]);

const pascal = (v: string): string => v.replace(/(^|_)([a-z])/g, (_m, _s, c: string) => c.toUpperCase());

/**
 * OpenAPI 3.0: un `enum` con `nullable: true` en linea hace que openapi-python-client genere un campo NO nulo (o tres
 * enums partidos si se anade `null` al enum) y revienta con `None` (p. ej. `DocumentJobDto.category`). Se mueve cada
 * enum nullable a un componente compartido y la propiedad pasa a `{ nullable: true, allOf: [{ $ref }] }`, que el
 * generador Python respeta (`Enum | None`). Solo se aplica al spec interno (el que consume Python).
 */
export function hoistNullableEnums(document: OpenAPIObject): OpenAPIObject {
  const schemas = (document.components?.schemas ?? {}) as Record<string, Record<string, unknown>>;
  for (const [schemaName, schema] of Object.entries({ ...schemas })) {
    const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
    if (!props) continue;
    for (const [propName, prop] of Object.entries(props)) {
      if (prop.nullable !== true || !Array.isArray(prop.enum)) continue;
      const values = (prop.enum as unknown[]).filter((v) => v !== null);
      const name = SHARED_ENUM_NAMES.get(JSON.stringify(values)) ?? `${schemaName}${pascal(propName)}`;
      schemas[name] ??= { type: prop.type ?? 'string', enum: values };
      const { type: _t, enum: _e, nullable, ...rest } = prop;
      props[propName] = { ...rest, nullable, allOf: [{ $ref: `#/components/schemas/${name}` }] };
    }
  }
  return document;
}
