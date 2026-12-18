import { defineConfig, devices } from '@playwright/test';

/**
 * E2E de sistema (KAN-39): el navegador entra por nginx (BASE_URL, default :8080)
 * y recorre web -> Nest (/api/v1) -> agente (/api/agent/v1). El stack debe estar arriba
 * (ver `pnpm nx run e2e-system:e2e:stack` o `stack-up`).
 */
export default defineConfig({
  testDir: './src',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
