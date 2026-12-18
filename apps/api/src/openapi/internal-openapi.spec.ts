import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OpenAPIObject } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { buildInternalOpenApiDocument, buildOpenApiDocument } from './build-document';

type Operation = {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  security?: Record<string, string[]>[];
  responses: Record<string, { description?: string; content?: Record<string, { example?: unknown }> }>;
};

const ROOT = join(__dirname, '../../../..');
const INTERNAL_SPEC = join(ROOT, 'packages/app-api-client-py/openapi/app-internal.json');
const PUBLIC_SPEC = join(ROOT, 'packages/app-api-client/openapi/app.json');

const endpoints = (doc: OpenAPIObject) =>
  Object.entries(doc.paths).flatMap(([path, item]) => Object.keys(item as object).map((m) => `${m.toUpperCase()} ${path}`));

describe('OpenAPI: separacion publico / internal', () => {
  let app: INestApplication;
  let publicDoc: OpenAPIObject;
  let internalDoc: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register({ connectDatabase: false })] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    publicDoc = buildOpenApiDocument(app);
    internalDoc = buildInternalOpenApiDocument(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('el spec publico NO incluye rutas /internal', () => {
    for (const e of endpoints(publicDoc)) expect(e).not.toContain('/internal');
    expect(JSON.stringify(publicDoc)).not.toContain('ServiceToken');
  });

  it('el spec interno solo incluye /internal (sin prefijo /api/v1) y ninguna ruta publica', () => {
    expect(endpoints(internalDoc).sort()).toEqual(
      [
        'GET /internal/tenants/{tenant_id}',
        'GET /internal/users/{user_id}/organizations/{organization_id}/finance/catalogs',
        'POST /internal/users/{user_id}/organizations/{organization_id}/finance/counterparties',
        'GET /internal/users/{user_id}/organizations/{organization_id}/finance/entries',
        'POST /internal/users/{user_id}/organizations/{organization_id}/finance/drafts',
        'POST /internal/users/{user_id}/organizations/{organization_id}/finance/drafts/{draft_id}/confirm',
        'POST /internal/users/{user_id}/organizations/{organization_id}/finance/drafts/{draft_id}/discard',
        'PATCH /internal/users/{user_id}/organizations/{organization_id}/finance/entries/{entry_id}',
        'DELETE /internal/users/{user_id}/organizations/{organization_id}/finance/entries/{entry_id}',
        'GET /internal/users/{user_id}/organizations/{organization_id}/finance/reports/summary',
        'GET /internal/users/{user_id}/organizations/{organization_id}/finance/reports/payables',
        'GET /internal/tenants/{tenant_id}/restaurants',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/platform-connections',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/menu',
        'POST /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/menu/changes',
        'POST /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/hours/changes',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/publishing',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/images',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/posts/{post_id}/comments',
        'POST /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/posts',
        'POST /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/comments/reply',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/sales',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/payouts',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/top-items',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/discrepancies',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/operations',
        'GET /internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/reviews',
        'POST /internal/documents/jobs/claim',
        'GET /internal/tenants/{tenant_id}/documents',
        'GET /internal/tenants/{tenant_id}/documents/{document_id}',
        'GET /internal/tenants/{tenant_id}/documents/{document_id}/download-url',
        'PATCH /internal/tenants/{tenant_id}/documents/{document_id}/classification',
        'PATCH /internal/tenants/{tenant_id}/documents/{document_id}/index',
        'GET /internal/users/{user_id}/organizations',
        'GET /internal/users/{user_id}/membership',
      ].sort(),
    );
    for (const path of Object.keys(internalDoc.paths)) {
      expect(path.startsWith('/internal/')).toBe(true);
      expect(path).not.toContain('/api/v1');
    }
    expect(JSON.stringify(internalDoc)).not.toContain('/auth/');
  });

  it('cada operacion interna documenta summary, description, tag internal, seguridad y errores', () => {
    const ids = new Set<string>();
    for (const [path, item] of Object.entries(internalDoc.paths)) {
      const ops = item as unknown as Record<string, Operation>;
      for (const o of Object.values(ops)) {
      expect(o.summary).toBeTruthy();
      expect(o.description).toBeTruthy();
      expect(o.tags).toEqual(['internal']);
      expect(o.security).toEqual([{ ServiceToken: [] }]);
      expect(ids.has(o.operationId as string)).toBe(false);
      ids.add(o.operationId as string);
      expect(['200', '201', '204'].some((code) => o.responses[code]?.description)).toBe(true);
      // `claim` es cross-tenant (cola global): no apunta a un recurso, asi que no tiene 404
      for (const code of o.operationId === 'claimInternalDocumentJobs' ? ['401', '403', '422'] : ['401', '403', '404', '422']) {
        expect(o.responses[code]?.description).toBeTruthy();
      }
      expect(o.responses['401'].content?.['application/json'].example).toEqual({ detail: expect.any(String) });
      expect(o.responses['403'].content?.['application/json'].example).toEqual({ detail: expect.any(String) });
      expect(path).toBeTruthy();
      }
    }
    expect(internalDoc.components?.securitySchemes).toEqual({
      ServiceToken: expect.objectContaining({ type: 'apiKey', in: 'header', name: 'X-Service-Token' }),
    });
  });

  it('los DTOs internos llevan ejemplos', () => {
    const schemas = internalDoc.components?.schemas as Record<string, { properties: Record<string, { example?: unknown }> }>;
    expect(schemas.TenantDto.properties.name.example).toBeDefined();
    expect(schemas.RestaurantDto.properties.timezone.example).toBeDefined();
    expect(schemas.MembershipDto.properties.role.example).toBeDefined();
  });

  it('los enums nullable del spec interno son componentes compartidos con nullable (el cliente Python los parsea con None)', () => {
    const schemas = internalDoc.components?.schemas as Record<string, { properties?: Record<string, Record<string, unknown>>; enum?: unknown[] }>;
    const category = schemas.DocumentJobDto.properties?.category;
    expect(category).toMatchObject({ nullable: true, allOf: [{ $ref: '#/components/schemas/DocumentCategory' }] });
    expect(category?.enum).toBeUndefined();
    expect(schemas.DocumentCategory.enum).toContain('supplier_invoice');
    expect(schemas.DocumentErrorCode.enum).toContain('timeout');
    for (const [name, s] of Object.entries(schemas)) {
      for (const [prop, p] of Object.entries(s.properties ?? {})) {
        if (p.nullable === true) expect({ name, prop, inlineEnum: p.enum }).toEqual({ name, prop, inlineEnum: undefined });
      }
    }
  });

  it('los specs versionados coinciden con los generados (sin drift)', () => {
    expect(JSON.parse(readFileSync(INTERNAL_SPEC, 'utf8'))).toEqual(JSON.parse(JSON.stringify(internalDoc)));
    expect(JSON.parse(readFileSync(PUBLIC_SPEC, 'utf8'))).toEqual(JSON.parse(JSON.stringify(publicDoc)));
  });
});
