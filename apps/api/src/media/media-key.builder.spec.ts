import { buildMediaKey } from './media-key.builder';

const ORG = '3f0c1d2e-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const ID = '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f';

describe('buildMediaKey', () => {
  it('builds {env}/{org}/{kind}/{id}/original.{ext} and is deterministic', () => {
    const p = { env: 'prod', organizationId: ORG, kind: 'marketing_post' as const, assetId: ID, ext: 'jpg' };
    expect(buildMediaKey(p)).toBe(`prod/${ORG}/marketing_post/${ID}/original.jpg`);
    expect(buildMediaKey(p)).toBe(buildMediaKey({ ...p }));
  });

  it('supports variants', () => {
    expect(buildMediaKey({ env: 'local', organizationId: ORG, kind: 'other', assetId: ID, variant: 'thumb', ext: 'webp' })).toBe(`local/${ORG}/other/${ID}/thumb.webp`);
  });

  it('only emits URL-safe characters', () => {
    const k = buildMediaKey({ env: 'Staging-1', organizationId: ORG, kind: 'finance_receipt', assetId: ID, ext: 'png' });
    expect(k).toMatch(/^[a-z0-9_\-/.]+$/);
  });

  it.each([
    ['env with slash', { env: 'a/b' }],
    ['env with traversal', { env: '..' }],
    ['org not a uuid', { organizationId: '../x' }],
    ['asset not a uuid', { assetId: 'abc' }],
    ['ext with dot', { ext: 'jp.g' }],
    ['variant with slash', { variant: 'a/b' }],
  ])('rejects %s', (_n, patch) => {
    expect(() => buildMediaKey({ env: 'prod', organizationId: ORG, kind: 'other', assetId: ID, ext: 'jpg', ...patch })).toThrow();
  });
});
