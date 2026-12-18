import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/configuration';

const NONCE_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

export class CredentialsCipherError extends Error {
  override name = 'CredentialsCipherError';
}

/**
 * Cifrado de credenciales de plataformas en reposo (KAN-66): AES-256-GCM con claves versionadas.
 * Formato del blob: `version(1 byte) | nonce(12) | tag(16) | ciphertext`. El `aad` (p. ej. el id de la cuenta)
 * se autentica pero no se guarda: un blob copiado a otra fila no descifra. Rotacion: la clave nueva cifra,
 * las anteriores solo descifran (AGENT_CORE_CREDENTIALS_OLD_KEYS).
 */
@Injectable()
export class CredentialsCipher {
  constructor(@Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'credentials'>) {}

  private key(version: number): Buffer {
    const b64 = this.config.credentials.keys[version];
    if (!b64) throw new CredentialsCipherError(`Clave de cifrado v${version} no configurada`);
    const key = Buffer.from(b64, 'base64');
    if (key.length !== KEY_LEN) throw new CredentialsCipherError(`La clave v${version} debe tener 32 bytes (base64)`);
    return key;
  }

  encrypt(plaintext: string, aad: string): Buffer {
    const version = this.config.credentials.currentVersion;
    const nonce = randomBytes(NONCE_LEN);
    const cipher = createCipheriv('aes-256-gcm', this.key(version), nonce);
    cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([version]), nonce, cipher.getAuthTag(), ct]);
  }

  decrypt(blob: Buffer, aad: string): string {
    if (blob.length < 1 + NONCE_LEN + TAG_LEN) throw new CredentialsCipherError('Credenciales corruptas');
    const version = blob[0];
    const nonce = blob.subarray(1, 1 + NONCE_LEN);
    const tag = blob.subarray(1 + NONCE_LEN, 1 + NONCE_LEN + TAG_LEN);
    const ct = blob.subarray(1 + NONCE_LEN + TAG_LEN);
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key(version), nonce);
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    } catch (err) {
      if (err instanceof CredentialsCipherError) throw err;
      throw new CredentialsCipherError('No se pudieron descifrar las credenciales'); // sin detalles internos
    }
  }

  /** true si el blob esta cifrado con una clave anterior a la vigente (candidato a re-cifrar). */
  needsRotation(blob: Buffer): boolean {
    return blob[0] !== this.config.credentials.currentVersion;
  }
}
