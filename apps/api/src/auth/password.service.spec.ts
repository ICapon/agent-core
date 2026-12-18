import * as argon2 from 'argon2';
import { PasswordService } from './password.service';

/** Port de test_hash_and_verify (legacy). */
describe('PasswordService', () => {
  const svc = new PasswordService();

  it('hashea con argon2id y verifica', async () => {
    const h = await svc.hash('s3cret-pass');
    expect(h).not.toBe('s3cret-pass');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await svc.verify('s3cret-pass', h)).toBe(true);
    expect(await svc.verify('wrong', h)).toBe(false);
  });

  it('un hash malformado verifica false (no lanza)', async () => {
    expect(await svc.verify('x', 'not-a-hash')).toBe(false);
  });

  it('usa sal aleatoria', async () => {
    expect(await svc.hash('s3cret-pass')).not.toBe(await svc.hash('s3cret-pass'));
  });

  it('needsRehash: false para argon2id actual, true para parametros viejos, false para basura', async () => {
    expect(svc.needsRehash(await svc.hash('abc12345'))).toBe(false);
    const weak = await argon2.hash('abc12345', { type: argon2.argon2id, timeCost: 1, memoryCost: 1024 });
    expect(svc.needsRehash(weak)).toBe(true);
    expect(svc.needsRehash('garbage')).toBe(false);
  });

  it('verifyDummy no lanza (iguala tiempos cuando el email no existe)', async () => {
    await expect(svc.verifyDummy('whatever')).resolves.toBeUndefined();
  });
});
