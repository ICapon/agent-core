import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

const OPTIONS: argon2.Options = { type: argon2.argon2id };

/** Hash de passwords con argon2id. Nunca se loguea la password. */
@Injectable()
export class PasswordService {
  /** Hash dummy para igualar tiempos cuando el email no existe (anti user-enumeration por timing). */
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, OPTIONS);
  }

  async verify(password: string, hash: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false; // hash malformado
    }
  }

  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash('agent-core-dummy-password');
    await this.verify(password, await this.dummyHash);
  }

  needsRehash(hash: string): boolean {
    try {
      return argon2.needsRehash(hash, OPTIONS);
    } catch {
      return false;
    }
  }
}
