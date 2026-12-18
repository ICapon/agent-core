"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "./auth-context";

/**
 * Guard para vistas cliente privadas. Mientras carga muestra `fallback`;
 * sin sesion redirige a /login?next=<ruta actual>.
 */
export function RequireAuth({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== "unauthenticated") return;
    const next = `${pathname}${window.location.search}`;
    // session=expired: evita que el proxy (que ve una cookie obsoleta) devuelva al usuario a la app.
    router.replace(`/login?next=${encodeURIComponent(next)}&session=expired`);
  }, [status, pathname, router]);

  if (status !== "authenticated") return <>{fallback}</>;
  return <>{children}</>;
}
