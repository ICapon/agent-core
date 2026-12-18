"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, LayoutDashboard } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth/auth-context";
import { APP_HOME } from "@/lib/auth/redirect";
import { clearActiveRestaurant } from "@/lib/restaurants/active-restaurant";

export function useLogout() {
  const { logout } = useAuth();
  const router = useRouter();
  return async () => {
    clearActiveRestaurant();
    try {
      await logout();
    } catch {
      toast.error("No se pudo cerrar la sesión en el servidor");
    }
    router.refresh();
  };
}

/** Acciones de sesion del navbar de escritorio. */
export function AuthActions({ compact = false }: { compact?: boolean } = {}) {
  const { user, status } = useAuth();
  const handleLogout = useLogout();

  if (status === "loading") return <div className="h-8 w-40" aria-hidden />;

  if (user) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label="Menú de usuario" className={compact ? "w-full px-0" : undefined}>
            <span className="grid size-6 place-items-center rounded-full bg-accent text-xs font-bold text-accent-fg" aria-hidden>
              {user.name.trim()[0]?.toUpperCase() ?? "U"}
            </span>
            {!compact && <span className="max-w-32 truncate">{user.name}</span>}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel className="font-normal">
            <span className="block text-sm font-medium">{user.name}</span>
            <span className="block text-xs text-muted">{user.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={APP_HOME}><LayoutDashboard /> Ir a la app</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleLogout}>
            <LogOut /> Cerrar sesión
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <>
      <Button variant="ghost" size="sm" asChild><Link href="/login">Iniciar sesión</Link></Button>
      <Button size="sm" asChild><Link href="/register">Prueba gratis</Link></Button>
    </>
  );
}

/** Acciones de sesion del menu movil. */
export function MobileAuthActions({ onNavigate }: { onNavigate: () => void }) {
  const { user, status } = useAuth();
  const handleLogout = useLogout();

  if (status === "loading") return null;

  if (user) {
    return (
      <>
        <li className="py-3 text-sm text-muted">{user.email}</li>
        <li><Link href={APP_HOME} onClick={onNavigate} className="block py-3 text-lg text-muted">Ir a la app</Link></li>
        <li>
          <button type="button" className="block w-full py-3 text-left text-lg text-muted" onClick={() => { onNavigate(); void handleLogout(); }}>
            Cerrar sesión
          </button>
        </li>
      </>
    );
  }
  return (
    <>
      <li><Link href="/login" onClick={onNavigate} className="block py-3 text-lg text-muted">Iniciar sesión</Link></li>
      <li><Link href="/register" onClick={onNavigate} className="block py-3 text-lg text-muted">Prueba gratis</Link></li>
    </>
  );
}
