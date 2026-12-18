import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/configuration';
import { User } from '../database/entities';
import { AccessTokenGuard } from './access-token.guard';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

const config = loadConfig({ AGENT_CORE_JWT_SECRET: 'test-secret-test-secret-test-secret-0123456789' });
const tokens = new TokenService(new JwtService(), config);

const ctxWith = (cookies?: Record<string, string>) => {
  const req: Record<string, unknown> = { cookies };
  return {
    req,
    context: { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext,
  };
};

describe('AccessTokenGuard', () => {
  const user = { id: randomUUID(), isActive: true } as User;
  const findActiveUser = jest.fn();
  const guard = new AccessTokenGuard(tokens, { findActiveUser } as unknown as AuthService, config);

  beforeEach(() => findActiveUser.mockReset());

  it('sin cookie -> 401 "No autenticado"', async () => {
    await expect(guard.canActivate(ctxWith().context)).rejects.toThrow(new UnauthorizedException('No autenticado'));
  });

  it('cookie invalida -> 401', async () => {
    const { context } = ctxWith({ [config.cookies.accessName]: 'garbage' });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refresh token en la cookie de access -> 401', async () => {
    const { token } = await tokens.issueRefresh(user.id, randomUUID());
    const { context } = ctxWith({ [config.cookies.accessName]: token });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(findActiveUser).not.toHaveBeenCalled();
  });

  it('usuario inactivo o inexistente -> 401', async () => {
    const { token } = await tokens.issueAccess(user.id, randomUUID());
    findActiveUser.mockResolvedValue(null);
    await expect(guard.canActivate(ctxWith({ [config.cookies.accessName]: token }).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('token valido: deja user, tenantId y sessionId (jti) en req.auth', async () => {
    const tenant = randomUUID();
    const { token } = await tokens.issueAccess(user.id, tenant);
    findActiveUser.mockResolvedValue(user);
    const { context, req } = ctxWith({ [config.cookies.accessName]: token });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.auth).toEqual({ user, tenantId: tenant, sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(findActiveUser).toHaveBeenCalledWith(user.id);
  });
});
