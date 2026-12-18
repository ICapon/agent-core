import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { loadConfig } from '../config/configuration';
import { RATE_LIMIT_SCOPE, RateLimitGuard, clientIp } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

const cfg = (attempts: number, windowSeconds = 60) =>
  loadConfig({
    AGENT_CORE_AUTH_RATE_LIMIT_ATTEMPTS: String(attempts),
    AGENT_CORE_AUTH_RATE_LIMIT_WINDOW_SECONDS: String(windowSeconds),
  });

describe('RateLimitService', () => {
  it('permite hasta N intentos y luego bloquea con Retry-After', () => {
    const svc = new RateLimitService(cfg(3, 60));
    const now = 1_000_000;
    expect([1, 2, 3].map(() => svc.hit('login', '1.1.1.1', now).allowed)).toEqual([true, true, true]);
    const blocked = svc.hit('login', '1.1.1.1', now + 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBe(50);
  });

  it('cuenta por scope e IP de forma independiente', () => {
    const svc = new RateLimitService(cfg(1));
    expect(svc.hit('login', 'a').allowed).toBe(true);
    expect(svc.hit('login', 'a').allowed).toBe(false);
    expect(svc.hit('login', 'b').allowed).toBe(true);
    expect(svc.hit('register', 'a').allowed).toBe(true);
  });

  it('la ventana expira y reset() limpia', () => {
    const svc = new RateLimitService(cfg(1, 10));
    const now = 5_000;
    svc.hit('s', 'ip', now);
    expect(svc.hit('s', 'ip', now + 1).allowed).toBe(false);
    expect(svc.hit('s', 'ip', now + 10_001).allowed).toBe(true);
    svc.reset();
    expect(svc.hit('s', 'ip').allowed).toBe(true);
  });
});

describe('RateLimitGuard', () => {
  const ctx = (scope: string | undefined, headers: Record<string, string> = {}) => {
    const setHeader = jest.fn();
    const handler = () => undefined;
    if (scope) Reflect.defineMetadata(RATE_LIMIT_SCOPE, scope, handler);
    const context = {
      getHandler: () => handler,
      switchToHttp: () => ({
        getRequest: () => ({ headers, ip: '9.9.9.9', socket: {} }),
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;
    return { context, setHeader };
  };

  it('sin scope no limita', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimitService(cfg(0)));
    expect(guard.canActivate(ctx(undefined).context)).toBe(true);
  });

  it('lanza 429 con Retry-After al exceder', () => {
    const guard = new RateLimitGuard(new Reflector(), new RateLimitService(cfg(1)));
    const first = ctx('login');
    expect(guard.canActivate(first.context)).toBe(true);
    const second = ctx('login');
    expect(() => guard.canActivate(second.context)).toThrow(HttpException);
    expect(second.setHeader).toHaveBeenCalledWith('Retry-After', expect.stringMatching(/^\d+$/));
    try {
      guard.canActivate(ctx('login').context);
    } catch (e) {
      expect((e as HttpException).getStatus()).toBe(429);
    }
  });

  it('usa la primera IP de X-Forwarded-For', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': '2.2.2.2, 3.3.3.3' }, ip: '9.9.9.9', socket: {} } as never)).toBe(
      '2.2.2.2',
    );
    expect(clientIp({ headers: {}, ip: '9.9.9.9', socket: {} } as never)).toBe('9.9.9.9');
  });
});
