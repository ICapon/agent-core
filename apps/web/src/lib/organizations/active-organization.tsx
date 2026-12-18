"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useOrganizations } from "./queries";
import type { Organization } from "./types";

export type ActiveOrganizationValue = {
  /** Organizacion activa (la primera no archivada), o null mientras carga / si no hay ninguna. */
  organization: Organization | null;
  organizationId: string | null;
  isLoading: boolean;
};

const ActiveOrganizationContext = createContext<ActiveOrganizationValue | null>(null);

/** Tenencia: solo la organizacion activa; sin selector. Se resuelve a la primera organizacion no archivada. */
export function ActiveOrganizationProvider({ children }: { children: ReactNode }) {
  const query = useOrganizations();
  const organization = useMemo(() => query.data?.find((o) => !o.archived_at) ?? null, [query.data]);
  const value = useMemo<ActiveOrganizationValue>(
    () => ({ organization, organizationId: organization?.id ?? null, isLoading: query.isPending }),
    [organization, query.isPending],
  );
  return <ActiveOrganizationContext.Provider value={value}>{children}</ActiveOrganizationContext.Provider>;
}

export function useActiveOrganization(): ActiveOrganizationValue {
  const ctx = useContext(ActiveOrganizationContext);
  if (!ctx) throw new Error("useActiveOrganization debe usarse dentro de <ActiveOrganizationProvider>");
  return ctx;
}
