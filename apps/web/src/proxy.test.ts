// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";
import { safeNext } from "@/lib/auth/redirect";

const req = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3100${path}`, cookie ? { headers: { cookie } } : undefined);
const location = (res: Response) => res.headers.get("location");

describe("proxy", () => {
  it("/app/* sin cookie -> /login?next=", () => {
    const res = proxy(req("/app/agentes?x=1"));
    expect(res.status).toBe(307);
    expect(location(res)).toBe("http://localhost:3100/login?next=%2Fapp%2Fagentes%3Fx%3D1");
  });

  it("/app con cualquiera de las cookies de sesion pasa", () => {
    expect(location(proxy(req("/app", "agent_core_access_token=a")))).toBeNull();
    expect(location(proxy(req("/app/x", "agent_core_session=1")))).toBeNull();
  });

  it("/login con sesion -> app o next seguro", () => {
    expect(location(proxy(req("/login", "agent_core_access_token=a")))).toBe("http://localhost:3100/app/chat");
    expect(location(proxy(req("/login?next=/app/x", "agent_core_access_token=a")))).toBe("http://localhost:3100/app/x");
    expect(location(proxy(req("/login?next=//evil.com", "agent_core_access_token=a")))).toBe("http://localhost:3100/app/chat");
  });

  it("/ (landing) con sesion -> app; sin sesion pasa", () => {
    expect(location(proxy(req("/", "agent_core_access_token=a")))).toBe("http://localhost:3100/app/chat");
    expect(location(proxy(req("/")))).toBeNull();
  });

  it("access expirado pero marcadora vigente: / va a la app y /app/* no manda al login", () => {
    expect(location(proxy(req("/", "agent_core_session=1")))).toBe("http://localhost:3100/app/chat");
    expect(location(proxy(req("/app/chat", "agent_core_session=1")))).toBeNull();
  });

  it("/login sin sesion, o con session=expired, no redirige", () => {
    expect(location(proxy(req("/login")))).toBeNull();
    expect(location(proxy(req("/login?session=expired", "agent_core_access_token=a")))).toBeNull();
  });
});

describe("safeNext", () => {
  it("solo acepta rutas internas", () => {
    expect(safeNext("/app/x")).toBe("/app/x");
    expect(safeNext("https://evil.com")).toBe("/app/chat");
    expect(safeNext("//evil.com")).toBe("/app/chat");
    expect(safeNext(null)).toBe("/app/chat");
  });
});
