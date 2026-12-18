/** Ruta privada por defecto tras iniciar sesion. */
export const APP_HOME = "/app/chat";

/** Solo acepta rutas internas ("/algo"); evita open redirects ("//evil.com", "https://..."). */
export function safeNext(next: string | null | undefined, fallback: string = APP_HOME): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
