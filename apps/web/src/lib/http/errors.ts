import { isAxiosError } from "axios";

/** Error unico de la capa HTTP: `status` (0 = sin conexion) + `message` con el detalle del backend. */
export class ApiError extends Error {
  readonly status: number;
  /** Cuerpo JSON de la respuesta de error (p. ej. `{ code: "quota_exceeded", quota, limit, used }`), si lo hubo. */
  readonly body?: Record<string, unknown>;
  constructor(status: number, detail: string, body?: Record<string, unknown>) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
  /** Código estructurado del backend (`body.code`), si existe. */
  get code(): string | undefined {
    return typeof this.body?.code === "string" ? this.body.code : undefined;
  }
}

function detailToMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  // FastAPI 422: [{ msg, loc, ... }]
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((d) => (d && typeof d === "object" && "msg" in d ? String(d.msg) : null))
      .filter(Boolean);
    if (msgs.length) return msgs.join(". ");
  }
  return fallback;
}

/** Normaliza cualquier fallo (axios, red, otro) a `ApiError`; conserva la forma `{ detail }` del backend. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (isAxiosError(error)) {
    if (!error.response) return new ApiError(0, "No se pudo conectar con el servidor");
    const { status, data } = error.response;
    const detail = data && typeof data === "object" && "detail" in data ? (data as { detail: unknown }).detail : undefined;
    const body = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
    return new ApiError(status, detailToMessage(detail, `Error ${status}`), body);
  }
  return new ApiError(0, error instanceof Error ? error.message : "Error desconocido");
}

export const isUnauthorized = (e: unknown) => e instanceof ApiError && e.status === 401;
