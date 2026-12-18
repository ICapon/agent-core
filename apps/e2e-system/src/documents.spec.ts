import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// KAN-324 (cierre F7): subida -> clasificacion con el LLM falso (por palabras clave) -> aparece clasificado en la biblioteca.
// Requiere el stack con S3 local (docker-compose.e2e.yml: `s3`, `s3-init`) y el worker de documentos activo en el agente.
const PASSWORD = 'e2e-Passw0rd!';
const rnd = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const INVOICE = [
  'FACTURA A-1234', 'Proveedor: Su Karne SA de CV', 'Folio fiscal UUID 5F0C1E2A', 'RFC SKA010101AAA', 'CFDI de ingreso',
  'Subtotal 1,624.14', 'IVA 259.86', 'Total: $1,884.00', 'Vencimiento 2026-12-31',
].join('\n');

async function register(page: Page, email: string) {
  await page.goto('/register');
  await page.getByLabel('Nombre').fill('Docs E2E');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/app\/chat$/);
}

/** Subida real: URL presignada (POST a S3) + `complete`; el host interno `s3:8333` se reescribe al puerto publicado. */
async function uploadDocument(request: APIRequestContext, orgId: string, content: string, filename: string) {
  const buffer = Buffer.from(`${content}\nReferencia ${rnd()}\n`);
  const created = await request.post(`/api/v1/organizations/${orgId}/media/uploads`, {
    data: { kind: 'finance_document', content_type: 'text/plain', size_bytes: buffer.length, filename },
  });
  expect(created.status(), await created.text()).toBe(201);
  const up = await created.json();
  const url = String(up.url).replace('http://s3:8333', 'http://localhost:8333');
  const put = await request.post(url, { multipart: { ...up.fields, file: { name: filename, mimeType: 'text/plain', buffer } } });
  expect([200, 201, 204], await put.text()).toContain(put.status());
  const done = await request.post(`/api/v1/organizations/${orgId}/media/${up.asset_id}/complete`);
  expect(done.status(), await done.text()).toBe(200);
  return up.asset_id as string;
}

test('documentos: subida, clasificacion con LLM falso y aparece clasificado en la biblioteca', async ({ page }) => {
  await register(page, `e2e-docs-${rnd()}@example.com`);
  const orgsBody = await (await page.request.get('/api/v1/organizations')).json();
  const orgs: { id: string }[] = Array.isArray(orgsBody) ? orgsBody : orgsBody.items;
  const res = await page.request.post('/api/v1/restaurants', {
    data: {
      name: `Docs ${rnd()}`, currency: 'MXN', timezone: 'America/Mexico_City', organization_id: orgs[0].id,
      branches: [{ name: 'Centro', address: 'Calle 1', hours: {} }],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { id } = await res.json();

  const filename = `factura-${rnd()}.txt`;
  const assetId = await uploadDocument(page.request, orgs[0].id, INVOICE, filename);

  await page.goto(`/app/r/${id}/documents`);
  const list = page.getByRole('list', { name: 'Documentos' });
  // El worker del agente (cada 2 s) clasifica con el LLM falso; la lista se refresca sola mientras haya pendientes.
  await expect(list).toContainText('Factura de proveedor', { timeout: 45_000 });
  await expect(list).toContainText('Clasificado');
  await expect(list).toContainText('Su Karne');

  // Estado real en la API: clasificado por la IA, con los datos extraidos e indexado para el chat.
  const docUrl = `/api/v1/organizations/${orgs[0].id}/documents/${assetId}`;
  await expect
    .poll(async () => (await (await page.request.get(docUrl)).json()).index_status, { timeout: 30_000 })
    .toBe('indexed');
  const doc = await (await page.request.get(docUrl)).json();
  expect(doc).toMatchObject({ category: 'supplier_invoice', classified_by: 'ai', amount: '1884.00' });
});
