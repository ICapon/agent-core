import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const PASSWORD = 'e2e-Passw0rd!';
const uniqueEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

/** El chat exige restaurante activo (F7): con un solo restaurante se autoselecciona. */
async function createRestaurant(request: APIRequestContext, name: string) {
  const orgsRes = await request.get('/api/v1/organizations');
  expect(orgsRes.ok()).toBeTruthy();
  const orgsBody = await orgsRes.json();
  const orgs: { id: string }[] = Array.isArray(orgsBody) ? orgsBody : orgsBody.items;
  const res = await request.post('/api/v1/restaurants', {
    data: { name, currency: 'MXN', timezone: 'America/Mexico_City', organization_id: orgs[0].id, branches: [] },
  });
  expect(res.status(), await res.text()).toBe(201);
}

async function register(page: Page, name: string, email: string) {
  await page.goto('/register');
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  // La app arranca en /app/chat (APP_HOME); los tests que necesitan el inicio navegan a /app.
  await expect(page).toHaveURL(/\/app\/chat$/);
  await page.goto('/app');
}

test('ruta privada sin sesion redirige a /login', async ({ page }) => {
  await page.goto('/app/chat');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fchat/);
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
});

test('registro, sesion visible en la navbar, logout y login', async ({ page }) => {
  const email = uniqueEmail();
  await register(page, 'Ana E2E', email);
  await expect(page.getByRole('heading', { name: 'Hola, Ana E2E' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menú de usuario' })).toContainText('Ana E2E');

  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  // Se llego a /login desde /app (?next=%2Fapp), asi que el login vuelve a /app.
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('button', { name: 'Menú de usuario' })).toContainText('Ana E2E');
});

test('chat: respuesta en streaming del agente y historial tras recargar', async ({ page }) => {
  await register(page, 'Beto E2E', uniqueEmail());
  await createRestaurant(page.request, `Taqueria ${Date.now()}`);
  await page.goto('/app/chat');

  await page.getByTestId('chat-input').fill('hola agente');
  await page.getByTestId('chat-send').click();

  const reply = page.getByTestId('chat-message-assistant');
  await expect(reply).toHaveText('Hola, soy el agente e2e. Dijiste: hola agente');
  await expect(reply).toHaveAttribute('data-status', 'complete');
  await expect(page).toHaveURL(/\/app\/chat\?c=[0-9a-f-]{36}/);

  // Historial: tras recargar se recupera la conversacion (GET /conversations/{id}/messages).
  await page.reload();
  await expect(page.getByTestId('chat-message-user')).toHaveText('hola agente');
  await expect(page.getByTestId('chat-message-assistant')).toHaveText('Hola, soy el agente e2e. Dijiste: hola agente');
});

// KAN-55: Equipo e invitaciones de punta a punta (web -> nginx -> Nest).
test('equipo: el owner invita por enlace, el invitado se registra y acepta; otra cuenta recibe 403 y el enlace no se reutiliza', async ({ page, browser }) => {
  await register(page, 'Dueña E2E', uniqueEmail());
  await page.getByRole('link', { name: /^Equipo/ }).first().click();
  await expect(page).toHaveURL(/\/app\/organizations\/[0-9a-f-]{36}\/team$/);
  const teamUrl = page.url();

  const inviteeEmail = uniqueEmail();
  await page.getByLabel('Email del invitado').fill(inviteeEmail);
  await page.getByLabel('Rol de la invitación').selectOption('approver');
  await page.getByRole('button', { name: 'Invitar' }).click();
  const link = await page.getByLabel('Enlace de invitación').inputValue();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByText(inviteeEmail).first()).toBeVisible();

  // Invitado sin cuenta: la vista previa es publica y el registro conserva el token.
  const inviteeCtx = await browser.newContext();
  const invitee = await inviteeCtx.newPage();
  await invitee.goto(link);
  await expect(invitee.getByRole('heading', { name: /Te invitaron a/ })).toBeVisible();
  await invitee.getByRole('link', { name: 'Crear cuenta' }).click();
  await invitee.getByLabel('Nombre').fill('Invitado E2E');
  await invitee.getByLabel('Correo').fill(inviteeEmail);
  await invitee.getByLabel('Contraseña').fill(PASSWORD);
  await invitee.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(invitee).toHaveURL(/\/invite\//);
  await invitee.getByRole('button', { name: 'Aceptar invitación' }).click();
  await expect(invitee).toHaveURL(/\/app\/organizations\/[0-9a-f-]{36}\/team$/);
  await expect(invitee.getByText('Tu rol: Aprobador')).toBeVisible();
  // Rol "approver": sin formulario de invitar.
  await expect(invitee.getByLabel('Email del invitado')).toHaveCount(0);

  // El owner ve al nuevo miembro; el token ya no sirve (404 indistinguible).
  await page.goto(teamUrl);
  await expect(page.getByText('Invitado E2E')).toBeVisible();
  const reuse = await browser.newContext();
  const reusePage = await reuse.newPage();
  await reusePage.goto(link);
  await expect(reusePage.getByRole('heading', { name: 'Invitación no válida' })).toBeVisible();

  // Otra cuenta con un enlace valido pero para otro email: 403 y se puede cambiar de cuenta.
  await page.getByLabel('Email del invitado').fill(uniqueEmail());
  await page.getByRole('button', { name: 'Invitar' }).click();
  const link2 = await page.getByLabel('Enlace de invitación').inputValue();
  const thiefCtx = await browser.newContext();
  const thief = await thiefCtx.newPage();
  await register(thief, 'Intrusa E2E', uniqueEmail());
  await thief.goto(link2);
  await thief.getByRole('button', { name: 'Aceptar invitación' }).click();
  await expect(thief.getByText(/es para otra cuenta/)).toBeVisible();

  await Promise.all([inviteeCtx.close(), reuse.close(), thiefCtx.close()]);
});
