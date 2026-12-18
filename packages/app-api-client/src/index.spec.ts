import { describe, expect, it } from 'vitest';
import { Configuration, HealthApi, OrganizationsApi } from './index.js';

describe('app-api-client (typescript-axios)', () => {
  it('exports typed *Api classes configured with basePath and withCredentials', () => {
    const config = new Configuration({ basePath: 'http://gateway.test', baseOptions: { withCredentials: true } });
    const organizations = new OrganizationsApi(config);
    expect(organizations).toBeInstanceOf(OrganizationsApi);
    expect(typeof organizations.listOrganizations).toBe('function');
    expect(config.baseOptions?.withCredentials).toBe(true);
  });

  it('uses the renamed operationIds', () => {
    expect(typeof HealthApi.prototype.getHealth).toBe('function');
  });
});
