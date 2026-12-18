import { InvalidSignedRequestError, signRequest, verifySignedRequest } from './signed-request';

const SECRET = 'app-secret';

describe('verifySignedRequest', () => {
  it('accepts a correctly signed request and returns the user id', () => {
    expect(verifySignedRequest(signRequest({ user_id: '1234' }, SECRET), SECRET).user_id).toBe('1234');
  });

  it.each([
    ['wrong secret', signRequest({ user_id: '1' }, 'other'), SECRET],
    ['no dot', 'abc', SECRET],
    ['empty parts', '.', SECRET],
    ['three parts', 'a.b.c', SECRET],
    ['empty string', '', SECRET],
  ])('rejects %s', (_n, sr, secret) => {
    expect(() => verifySignedRequest(sr, secret)).toThrow(InvalidSignedRequestError);
  });

  it('rejects a tampered payload even with the original signature', () => {
    const [sig] = signRequest({ user_id: '1' }, SECRET).split('.');
    const forged = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '999' })).toString('base64url');
    expect(() => verifySignedRequest(`${sig}.${forged}`, SECRET)).toThrow('Invalid signature');
  });

  it('rejects another algorithm or a missing / oversized user_id', () => {
    expect(() => verifySignedRequest(signRequest({ user_id: '1', algorithm: 'HMAC-SHA1' }, SECRET), SECRET)).toThrow('algorithm');
    expect(() => verifySignedRequest(signRequest({ user_id: '' }, SECRET), SECRET)).toThrow('user_id');
    expect(() => verifySignedRequest(signRequest({ user_id: 'x'.repeat(65) }, SECRET), SECRET)).toThrow('user_id');
  });
});
