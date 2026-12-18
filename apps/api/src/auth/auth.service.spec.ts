import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { Membership, Organization, RefreshToken, User } from '../database/entities';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenError, TokenService } from './token.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = '22222222-2222-4222-8222-222222222222';
const JTI = '33333333-3333-4333-8333-333333333333';

function makeUser(over: Partial<User> = {}): User {
  return { id: USER_ID, email: 'ana@example.com', name: 'Ana', passwordHash: 'hash', isActive: true, ...over } as User;
}

function setup() {
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue(undefined),
  };
  const manager = {
    exists: jest.fn().mockResolvedValue(false),
    create: jest.fn((_e: unknown, v: object) => ({ ...v })),
    save: jest.fn(async (v: object) => ({ id: 'generated-id', ...v })),
    findOne: jest.fn(),
    insert: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(() => qb),
  };
  const ds = { manager, transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)) };
  const passwords = {
    hash: jest.fn().mockResolvedValue('hashed'),
    verify: jest.fn().mockResolvedValue(true),
    verifyDummy: jest.fn().mockResolvedValue(undefined),
    needsRehash: jest.fn().mockReturnValue(false),
  };
  const tokens = {
    issueAccess: jest.fn().mockResolvedValue({ token: 'ACCESS', jti: 'a', expiresAt: new Date() }),
    issueRefresh: jest
      .fn()
      .mockResolvedValue({ token: 'REFRESH', jti: JTI, expiresAt: new Date(Date.now() + 86_400_000) }),
    verify: jest.fn().mockResolvedValue({ jti: JTI }),
  };
  const svc = new AuthService(
    ds as never,
    passwords as unknown as PasswordService,
    tokens as unknown as TokenService,
  );
  return { svc, manager, ds, passwords, tokens, qb };
}

describe('AuthService', () => {
  describe('register', () => {
    it('crea usuario, organizacion y membership owner y abre sesion con tenant_id', async () => {
      const { svc, manager, tokens } = setup();
      manager.findOne.mockResolvedValue(null); // sin membership previa en startSession -> usa la creada
      manager.save
        .mockResolvedValueOnce(makeUser())
        .mockResolvedValueOnce({ id: TENANT_ID, name: 'Ana' })
        .mockResolvedValueOnce({});
      manager.findOne.mockResolvedValueOnce({ organizationId: TENANT_ID });
      const session = await svc.register('Ana', 'ana@example.com', 'pw-12345678');
      expect(manager.create).toHaveBeenCalledWith(User, expect.objectContaining({ email: 'ana@example.com', passwordHash: 'hashed' }));
      expect(manager.create).toHaveBeenCalledWith(Organization, { name: 'Ana' });
      expect(manager.create).toHaveBeenCalledWith(Membership, expect.objectContaining({ role: 'owner', organizationId: TENANT_ID }));
      expect(tokens.issueAccess).toHaveBeenCalledWith(USER_ID, TENANT_ID);
      expect(tokens.issueRefresh).toHaveBeenCalledWith(USER_ID, TENANT_ID);
      expect(manager.insert).toHaveBeenCalledWith(RefreshToken, expect.objectContaining({ id: JTI, userId: USER_ID }));
      expect(session.tokens).toEqual({ access: 'ACCESS', refresh: 'REFRESH' });
    });

    it('email existente -> 409', async () => {
      const { svc, manager } = setup();
      manager.exists.mockResolvedValue(true);
      await expect(svc.register('Ana', 'ana@example.com', 'pw-12345678')).rejects.toThrow(
        new ConflictException('El email ya esta registrado'),
      );
    });

    it('violacion de unicidad (carrera) -> 409', async () => {
      const { svc, ds } = setup();
      ds.transaction.mockRejectedValue(new QueryFailedError('INSERT', [], Object.assign(new Error('dup'), { code: '23505' })));
      await expect(svc.register('Ana', 'ana@example.com', 'pw-12345678')).rejects.toBeInstanceOf(ConflictException);
    });

    it('otros errores de BD se propagan', async () => {
      const { svc, ds } = setup();
      ds.transaction.mockRejectedValue(new Error('boom'));
      await expect(svc.register('Ana', 'ana@example.com', 'pw-12345678')).rejects.toThrow('boom');
    });
  });

  describe('login', () => {
    it('email desconocido: verifica hash dummy y responde 401 generico', async () => {
      const { svc, manager, passwords } = setup();
      manager.findOne.mockResolvedValue(null);
      await expect(svc.login('x@example.com', 'whatever1')).rejects.toThrow(new UnauthorizedException('Credenciales invalidas'));
      expect(passwords.verifyDummy).toHaveBeenCalledWith('whatever1');
    });

    it('password incorrecta -> mismo 401', async () => {
      const { svc, manager, passwords } = setup();
      manager.findOne.mockResolvedValue(makeUser());
      passwords.verify.mockResolvedValue(false);
      await expect(svc.login('ana@example.com', 'bad')).rejects.toThrow(new UnauthorizedException('Credenciales invalidas'));
    });

    it('usuario inactivo -> 401', async () => {
      const { svc, manager } = setup();
      manager.findOne.mockResolvedValue(makeUser({ isActive: false }));
      await expect(svc.login('ana@example.com', 'pw-12345678')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('ok: devuelve sesion y re-hashea si los parametros cambiaron', async () => {
      const { svc, manager, passwords } = setup();
      manager.findOne.mockResolvedValueOnce(makeUser()).mockResolvedValueOnce({ organizationId: TENANT_ID });
      passwords.needsRehash.mockReturnValue(true);
      const session = await svc.login('ana@example.com', 'pw-12345678');
      expect(session.tokens.access).toBe('ACCESS');
      expect(manager.update).toHaveBeenCalledWith(User, USER_ID, { passwordHash: 'hashed' });
    });
  });

  describe('refresh', () => {
    const valid = (over: object = {}) => ({
      id: JTI,
      userId: USER_ID,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      ...over,
    });

    it('sin token o token invalido -> 401', async () => {
      const { svc, tokens } = setup();
      await expect(svc.refresh(undefined)).rejects.toThrow(new UnauthorizedException('Refresh token invalido'));
      tokens.verify.mockRejectedValue(new TokenError('bad'));
      await expect(svc.refresh('garbage')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('fila inexistente o expirada -> 401', async () => {
      const { svc, manager } = setup();
      manager.findOne.mockResolvedValueOnce(null);
      await expect(svc.refresh('t')).rejects.toBeInstanceOf(UnauthorizedException);
      manager.findOne.mockResolvedValueOnce(valid({ expiresAt: new Date(Date.now() - 1000) }));
      await expect(svc.refresh('t')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('reuso dentro de la ventana de gracia: 401 sin revocar las demas sesiones (carrera legitima)', async () => {
      const { svc, manager, qb } = setup();
      manager.findOne.mockResolvedValueOnce(valid({ revokedAt: new Date() }));
      await expect(svc.refresh('t')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(qb.execute).not.toHaveBeenCalled();
    });

    it('reuso de un token revocado: revoca TODA la familia y responde 401', async () => {
      const { svc, manager, qb } = setup();
      manager.findOne.mockResolvedValueOnce(valid({ revokedAt: new Date(Date.now() - 60_000) }));
      await expect(svc.refresh('t')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(qb.where).toHaveBeenCalledWith('user_id = :userId AND revoked_at IS NULL', { userId: USER_ID });
      expect(qb.execute).toHaveBeenCalled();
    });

    it('usuario inactivo -> 401 sin rotar', async () => {
      const { svc, manager } = setup();
      manager.findOne.mockResolvedValueOnce(valid()).mockResolvedValueOnce(makeUser({ isActive: false }));
      await expect(svc.refresh('t')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('ok: revoca el anterior (con lock) y emite sesion nueva', async () => {
      const { svc, manager } = setup();
      manager.findOne
        .mockResolvedValueOnce(valid())
        .mockResolvedValueOnce(makeUser())
        .mockResolvedValueOnce({ organizationId: TENANT_ID });
      const session = await svc.refresh('t');
      expect(manager.findOne).toHaveBeenNthCalledWith(1, RefreshToken, {
        where: { id: JTI },
        lock: { mode: 'pessimistic_write' },
      });
      expect(manager.update).toHaveBeenCalledWith(RefreshToken, JTI, { revokedAt: expect.any(Date) });
      expect(session.tokens).toEqual({ access: 'ACCESS', refresh: 'REFRESH' });
    });
  });

  describe('logout', () => {
    it('es idempotente: sin token o token invalido no hace nada', async () => {
      const { svc, tokens, qb } = setup();
      await expect(svc.logout(undefined)).resolves.toBeUndefined();
      tokens.verify.mockRejectedValue(new TokenError('bad'));
      await expect(svc.logout('garbage')).resolves.toBeUndefined();
      expect(qb.execute).not.toHaveBeenCalled();
    });

    it('revoca el refresh token actual', async () => {
      const { svc, qb } = setup();
      await svc.logout('t');
      expect(qb.where).toHaveBeenCalledWith('id = :jti AND revoked_at IS NULL', { jti: JTI });
      expect(qb.execute).toHaveBeenCalled();
    });
  });

  describe('findActiveUser', () => {
    it('devuelve null si esta inactivo o no existe', async () => {
      const { svc, manager } = setup();
      manager.findOne.mockResolvedValueOnce(makeUser({ isActive: false }));
      expect(await svc.findActiveUser(USER_ID)).toBeNull();
      manager.findOne.mockResolvedValueOnce(null);
      expect(await svc.findActiveUser(USER_ID)).toBeNull();
      manager.findOne.mockResolvedValueOnce(makeUser());
      expect((await svc.findActiveUser(USER_ID))?.id).toBe(USER_ID);
    });
  });
});
