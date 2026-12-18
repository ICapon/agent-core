import { randomBytes } from 'node:crypto';
import { CredentialsCipher, CredentialsCipherError } from './credentials-cipher';

const key = () => randomBytes(32).toString('base64');
const cipher = (currentVersion: number, keys: Record<number, string>) => new CredentialsCipher({ credentials: { currentVersion, keys } });

describe('CredentialsCipher', () => {
  const k1 = key();

  it('cifra y descifra; el blob no contiene el texto en claro y cada cifrado es distinto', () => {
    const c = cipher(1, { 1: k1 });
    const a = c.encrypt('secreto-uber', 'acc-1');
    const b = c.encrypt('secreto-uber', 'acc-1');
    expect(a.toString('latin1')).not.toContain('secreto-uber');
    expect(a.equals(b)).toBe(false);
    expect(a[0]).toBe(1);
    expect(c.decrypt(a, 'acc-1')).toBe('secreto-uber');
  });

  it('el aad liga el blob a su fila: copiarlo a otra cuenta falla', () => {
    const c = cipher(1, { 1: k1 });
    expect(() => c.decrypt(c.encrypt('x', 'acc-1'), 'acc-2')).toThrow(CredentialsCipherError);
  });

  it('detecta manipulacion, blobs cortos y claves incorrectas sin filtrar detalles', () => {
    const c = cipher(1, { 1: k1 });
    const blob = c.encrypt('x', 'a');
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;
    expect(() => c.decrypt(tampered, 'a')).toThrow('No se pudieron descifrar las credenciales');
    expect(() => c.decrypt(Buffer.alloc(5), 'a')).toThrow('corruptas');
    expect(() => cipher(1, { 1: key() }).decrypt(blob, 'a')).toThrow(CredentialsCipherError);
  });

  it('rotacion: con v2 vigente se cifra con v2 y aun se descifra lo cifrado con v1', () => {
    const old = cipher(1, { 1: k1 }).encrypt('viejo', 'a');
    const k2 = key();
    const rotated = cipher(2, { 1: k1, 2: k2 });
    expect(rotated.decrypt(old, 'a')).toBe('viejo');
    expect(rotated.needsRotation(old)).toBe(true);
    const fresh = rotated.encrypt('nuevo', 'a');
    expect(fresh[0]).toBe(2);
    expect(rotated.needsRotation(fresh)).toBe(false);
    // sin la clave vieja ya no se puede leer lo antiguo
    expect(() => cipher(2, { 2: k2 }).decrypt(old, 'a')).toThrow('v1 no configurada');
  });

  it('exige claves de 32 bytes', () => {
    expect(() => cipher(1, { 1: Buffer.alloc(16).toString('base64') }).encrypt('x', 'a')).toThrow('32 bytes');
    expect(() => cipher(1, {}).encrypt('x', 'a')).toThrow('no configurada');
  });
});
