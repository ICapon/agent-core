import { redactSecrets } from './audit.service';

describe('redactSecrets', () => {
  it('redacts secret-looking keys at any depth and keeps the rest', () => {
    const out = redactSecrets({
      proposal_id: 'p1',
      accessToken: 'abc',
      nested: { client_secret: 'x', ok: 1, list: [{ password: 'p', name: 'n' }] },
      signed_request: 'sig.payload',
      at: new Date('2026-01-01T00:00:00Z'),
    }) as Record<string, any>;
    expect(out).toEqual({
      proposal_id: 'p1',
      accessToken: '[redacted]',
      nested: { client_secret: '[redacted]', ok: 1, list: [{ password: '[redacted]', name: 'n' }] },
      signed_request: '[redacted]',
      at: new Date('2026-01-01T00:00:00Z'),
    });
  });

  it('does not mutate its input', () => {
    const input = { token: 't', a: { b: 1 } };
    redactSecrets(input);
    expect(input).toEqual({ token: 't', a: { b: 1 } });
  });
});
