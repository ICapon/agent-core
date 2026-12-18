const swcOptions = require('./jest.swc');

module.exports = {
  displayName: 'api-e2e',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/e2e/**/*.e2e-spec.ts'],
  globalSetup: '<rootDir>/e2e/support/global-setup.ts',
  setupFiles: ['<rootDir>/e2e/support/env.ts'],
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest', swcOptions],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  testTimeout: 30000,
};
