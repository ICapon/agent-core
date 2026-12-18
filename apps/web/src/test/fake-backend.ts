import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { vi } from "vitest";
import type { User } from "@/lib/auth/types";
import { http } from "@/lib/http/client";

type Reply = { status: number; body?: unknown };
const json = (status: number, body?: unknown): Reply => ({ status, body });

/**
 * Backend de auth en memoria sobre un adapter de axios (la instancia `http` compartida). `access`/`refresh` simulan las cookies
 * HttpOnly: se conservan entre "recargas" mientras se reutilice la misma instancia.
 */
export function createFakeBackend() {
  const users = new Map<string, { user: User; password: string }>();
  const state = { access: false, refresh: false, offline: false, calls: [] as string[] };
  let counter = 0;
  let current: User | null = null;

  const startSession = (user: User) => {
    current = user;
    state.access = true;
    state.refresh = true;
    return json(200, user);
  };

  const handle = async (config: InternalAxiosRequestConfig): Promise<Reply> => {
    const path = new URL(String(config.url), "http://localhost").pathname.replace(/^.*\/api\/v1/, "");
    const route = `${String(config.method).toUpperCase()} ${path}`;
    state.calls.push(route);
    const body = config.data ? JSON.parse(config.data) : {};

    switch (route) {
      case "POST /auth/register": {
        if (users.has(body.email)) return json(409, { detail: "El correo ya está registrado" });
        const user: User = {
          id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`,
          name: body.name,
          email: body.email,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        users.set(body.email, { user, password: body.password });
        return startSession(user);
      }
      case "POST /auth/login": {
        const rec = users.get(body.email);
        if (!rec || rec.password !== body.password) return json(401, { detail: "Credenciales inválidas" });
        return startSession(rec.user);
      }
      case "POST /auth/refresh":
        return state.refresh && current ? startSession(current) : json(401, { detail: "Refresh inválido" });
      case "POST /auth/logout":
        state.access = false;
        state.refresh = false;
        current = null;
        return json(204);
      case "GET /auth/me":
        return state.access && current ? json(200, current) : json(401, { detail: "No autenticado" });
      default:
        return json(404, { detail: "not found" });
    }
  };

  const adapter = vi.fn(async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    if (state.offline) throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
    const { status, body } = await handle(config);
    const response: AxiosResponse = { data: body, status, statusText: "", headers: {}, config };
    if (status >= 400) {
      throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, null, response);
    }
    return response;
  });

  http.defaults.adapter = adapter;
  return { state, adapter, users };
}
