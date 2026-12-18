// Debe fijarse antes de importar la app (loadConfig lee process.env en cada bootstrap).
process.env.AGENT_CORE_ENV = 'local';
process.env.AGENT_CORE_JWT_SECRET = 'test-secret-test-secret-test-secret-0123456789';
process.env.DATABASE_URL =
  process.env.API_TEST_DATABASE_URL ?? 'postgresql://agent_core:agent_core@localhost:5442/agent_core_api_test';
