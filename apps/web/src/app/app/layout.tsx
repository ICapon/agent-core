import { Suspense, type ReactNode } from "react";
import { RequireAuth } from "@/lib/auth/require-auth";
import { ActiveOrganizationProvider } from "@/lib/organizations/active-organization";
import { AppShell } from "@/components/app-shell/app-shell";

const loading = <div className="grid min-h-screen place-items-center text-muted">Cargando…</div>;

export default function PrivateLayout({ children }: { children: ReactNode }) {
  // Suspense fuera de RequireAuth/shell: usePathname en rutas dinamicas lo exige al prerenderizar
  return (
    <Suspense fallback={loading}>
      <RequireAuth fallback={loading}>
        <ActiveOrganizationProvider>
          <AppShell>{children}</AppShell>
        </ActiveOrganizationProvider>
      </RequireAuth>
    </Suspense>
  );
}
