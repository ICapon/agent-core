import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenAPIObject } from '@nestjs/swagger';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { buildOpenApiDocument } from './build-document';

type Operation = {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  responses: Record<string, { description?: string; content?: Record<string, { schema?: unknown; example?: unknown }>; headers?: object }>;
  requestBody?: { content: Record<string, { schema: { $ref: string } }> };
};

const SPEC_FILE = join(__dirname, '../../../../packages/app-api-client/openapi/app.json');

describe('OpenAPI spec de la App API', () => {
  let app: INestApplication;
  let doc: OpenAPIObject;
  const op = (path: string, method: 'get' | 'post'): Operation =>
    (doc.paths[path] as unknown as Record<string, Operation>)[method];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register({ connectDatabase: false })] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    doc = buildOpenApiDocument(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('expone exactamente los endpoints esperados', () => {
    const endpoints = Object.entries(doc.paths).flatMap(([path, item]) =>
      Object.keys(item as object).map((m) => `${m.toUpperCase()} ${path}`),
    );
    expect(endpoints.sort()).toEqual(
      [
        'GET /api/v1/health',
        'GET /api/v1/organizations/{organization_id}/documents',
        'GET /api/v1/organizations/{organization_id}/documents/quota',
        'GET /api/v1/organizations/{organization_id}/documents/{document_id}',
        'PATCH /api/v1/organizations/{organization_id}/documents/{document_id}',
        'DELETE /api/v1/organizations/{organization_id}/documents/{document_id}',
        'POST /api/v1/organizations/{organization_id}/documents/{document_id}/confirm',
        'POST /api/v1/organizations/{organization_id}/documents/{document_id}/reclassify',
        'GET /api/v1/organizations/{organization_id}/documents/{document_id}/url',
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/refresh',
        'POST /api/v1/auth/logout',
        'GET /api/v1/auth/me',
        'DELETE /api/v1/tenants/{tenant_id}',
        'GET /api/v1/organizations',
        'POST /api/v1/organizations',
        'GET /api/v1/organizations/{organization_id}',
        'PATCH /api/v1/organizations/{organization_id}',
        'GET /api/v1/organizations/{organization_id}/members',
        'PATCH /api/v1/organizations/{organization_id}/members/{user_id}',
        'DELETE /api/v1/organizations/{organization_id}/members/{user_id}',
        'POST /api/v1/organizations/{organization_id}/invitations',
        'GET /api/v1/organizations/{organization_id}/invitations',
        'DELETE /api/v1/organizations/{organization_id}/invitations/{invitation_id}',
        'GET /api/v1/invitations/{token}',
        'POST /api/v1/invitations/{token}/accept',
        'POST /api/v1/integrations/telegram/link-tokens',
        'GET /api/v1/integrations/telegram/link',
        'DELETE /api/v1/integrations/telegram/link',
        'POST /api/v1/integrations/meta/deauthorize',
        'POST /api/v1/integrations/meta/data-deletion',
        'GET /api/v1/integrations/meta/data-deletion/status',
        'GET /api/v1/organizations/{organization_id}/integrations/meta',
        'POST /api/v1/organizations/{organization_id}/integrations/meta/connect',
        'GET /api/v1/integrations/meta/callback',
        'PUT /api/v1/organizations/{organization_id}/integrations/meta/assets',
        'DELETE /api/v1/organizations/{organization_id}/integrations/meta',
        'POST /api/v1/organizations/{organization_id}/media',
        'POST /api/v1/organizations/{organization_id}/media/uploads',
        'POST /api/v1/organizations/{organization_id}/media/{media_id}/complete',
        'GET /api/v1/organizations/{organization_id}/media',
        'GET /api/v1/organizations/{organization_id}/media/{media_id}',
        'GET /api/v1/organizations/{organization_id}/media/{media_id}/url',
        'DELETE /api/v1/organizations/{organization_id}/media/{media_id}',
      ].sort(),
    );
  });

  it('todas las operaciones documentan summary, description, tags y operationId unico', () => {
    const ids = new Set<string>();
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const method of Object.keys(item as object)) {
        const o = op(path, method as 'get' | 'post');
        expect(o.summary).toBeTruthy();
        expect(o.description).toBeTruthy();
        expect(o.tags?.length).toBeGreaterThan(0);
        expect(o.operationId).toBeTruthy();
        expect(ids.has(o.operationId as string)).toBe(false);
        ids.add(o.operationId as string);
      }
    }
  });

  it.each([
    ['/api/v1/auth/register', 'post', ['201', '409', '422', '429']],
    ['/api/v1/auth/login', 'post', ['200', '401', '422', '429']],
    ['/api/v1/auth/refresh', 'post', ['200', '401']],
    ['/api/v1/auth/logout', 'post', ['204']],
    ['/api/v1/auth/me', 'get', ['200', '401']],
    ['/api/v1/health', 'get', ['200']],
  ] as const)('%s %s documenta respuestas %j', (path, method, codes) => {
    const responses = op(path, method).responses;
    for (const code of codes) expect(responses[code]?.description).toBeTruthy();
  });

  it('las respuestas de error usan {detail} y traen ejemplo', () => {
    const errors: [string, string][] = [
      ['/api/v1/auth/register', '409'],
      ['/api/v1/auth/register', '429'],
      ['/api/v1/auth/login', '401'],
      ['/api/v1/auth/login', '429'],
      ['/api/v1/auth/refresh', '401'],
      ['/api/v1/auth/me', '401'],
    ];
    for (const [path, code] of errors) {
      const method = path === '/api/v1/auth/me' ? 'get' : 'post';
      const json = op(path, method).responses[code].content?.['application/json'];
      expect(json?.schema).toEqual({ $ref: '#/components/schemas/ErrorResponseDto' });
      expect(json?.example).toEqual({ detail: expect.any(String) });
    }
    const validation = op('/api/v1/auth/register', 'post').responses['422'].content?.['application/json'];
    expect(validation?.schema).toEqual({ $ref: '#/components/schemas/ValidationErrorResponseDto' });
    expect(op('/api/v1/auth/login', 'post').responses['429'].headers).toHaveProperty('Retry-After');
  });

  it('los schemas de request/response llevan ejemplos y restricciones', () => {
    const schemas = doc.components?.schemas as Record<string, { properties: Record<string, { example?: unknown; minLength?: number }> }>;
    expect(schemas.RegisterDto.properties.email.example).toBe('ana@example.com');
    expect(schemas.RegisterDto.properties.password.minLength).toBe(8);
    expect(schemas.LoginDto.properties.password.example).toBeDefined();
    expect(schemas.UserDto.properties.id.example).toBeDefined();
    expect(schemas.UserDto.properties).not.toHaveProperty('password_hash');
    expect(schemas.ErrorResponseDto.properties.detail.example).toBeDefined();
    expect(op('/api/v1/auth/register', 'post').requestBody?.content['application/json'].schema.$ref).toBe(
      '#/components/schemas/RegisterDto',
    );
  });

  it('el spec versionado en app-api-client coincide con el generado (sin drift)', () => {
    const committed = JSON.parse(readFileSync(SPEC_FILE, 'utf8'));
    expect(committed).toEqual(JSON.parse(JSON.stringify(doc)));
  });
});
