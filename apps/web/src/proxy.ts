import { NextResponse, type NextRequest } from "next/server";
import { APP_HOME, safeNext } from "@/lib/auth/redirect";

const ACCESS_COOKIE = "agent_core_access_token";
// Marcadora de sesion (path /, HttpOnly, ttl del refresh). El refresh token tiene path /api/v1/auth y NO llega a
// las paginas; sin la marcadora, un access expirado se confundiria con "sin sesion".
const SESSION_COOKIE = "agent_core_session";

/**
 * Next 16 "proxy" (antes middleware). Solo comprueba la PRESENCIA de las cookies
 * de sesion (access o marcadora; esta ultima sobrevive al access y cubre la sesion renovable) (no puede validarlas); la validez real la decide el backend.
 *
 * - /app/*            sin cookie -> /login?next=<ruta>
 * - /               con cookie -> app (el landing es solo para visitantes).
 * - /login, /register con cookie -> app (salvo `session=expired`, que marca una
 *   cookie rechazada por el backend y evita un bucle de redirecciones).
 */
export function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  const hasSession = request.cookies.has(ACCESS_COOKIE) || request.cookies.has(SESSION_COOKIE);

  if (pathname === "/app" || pathname.startsWith("/app/")) {
    if (hasSession) return NextResponse.next();
    const url = new URL("/login", request.url);
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  // Landing: con sesion, la raiz lleva a la app.
  if (pathname === "/") {
    return hasSession ? NextResponse.redirect(new URL(APP_HOME, request.url)) : NextResponse.next();
  }

  if (hasSession && searchParams.get("session") !== "expired") {
    return NextResponse.redirect(new URL(safeNext(searchParams.get("next"), APP_HOME), request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/app", "/app/:path*", "/login", "/register"],
};
