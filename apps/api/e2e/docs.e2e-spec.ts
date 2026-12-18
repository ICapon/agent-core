import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { setupSwaggerUi } from '../src/openapi/build-document';

describe('Swagger UI (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register({ connectDatabase: false })],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    setupSwaggerUi(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sirve la UI en /api/docs', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs').expect(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('swagger');
  });

  it('sirve el JSON en /api/docs-json con los endpoints de auth y health', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(['/api/v1/health', '/api/v1/auth/register', '/api/v1/auth/me']),
    );
  });
});

describe('GET /api/docs-internal-json (e2e)', () => {
  const TOKEN = 'e2e-docs-token-0123456789';
  const saved = { ...process.env };

  const build = async (env: Record<string, string>): Promise<INestApplication> => {
    Object.assign(process.env, { AGENT_CORE_ENV: 'local', AGENT_CORE_SERVICE_TOKEN: TOKEN }, env);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register({ connectDatabase: false })],
    }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    setupSwaggerUi(app);
    await app.init();
    return app;
  };

  afterEach(() => {
    process.env = { ...saved };
  });

  it('401 sin token, 403 con token incorrecto, 200 con token valido (spec interno)', async () => {
    const app = await build({});
    try {
      const s = app.getHttpServer();
      await request(s).get('/api/docs-internal-json').expect(401);
      await request(s).get('/api/docs-internal-json').set('X-Service-Token', 'nope').expect(403);
      const res = await request(s).get('/api/docs-internal-json').set('X-Service-Token', TOKEN).expect(200);
      expect(Object.keys(res.body.paths).every((p) => p.startsWith('/internal/'))).toBe(true);
      const pub = await request(s).get('/api/docs-json').expect(200);
      expect(Object.keys(pub.body.paths)).not.toContain('/api/docs-internal-json');
      expect(Object.keys(res.body.paths)).not.toContain('/api/docs-internal-json');
    } finally {
      await app.close();
    }
  });

  it('falla cerrado si AGENT_CORE_SERVICE_TOKEN esta vacio (403)', async () => {
    const app = await build({ AGENT_CORE_SERVICE_TOKEN: '' });
    try {
      await request(app.getHttpServer()).get('/api/docs-internal-json').set('X-Service-Token', 'x').expect(403);
    } finally {
      await app.close();
    }
  });

  it('con la exposicion deshabilitada no existe (404 aun con token valido)', async () => {
    const app = await build({ AGENT_CORE_EXPOSE_INTERNAL_DOCS: 'false' });
    try {
      await request(app.getHttpServer()).get('/api/docs-internal-json').set('X-Service-Token', TOKEN).expect(404);
    } finally {
      await app.close();
    }
  });
});
