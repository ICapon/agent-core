"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  meQueryOptions,
  useLoginMutation,
  useLogoutMutation,
  useRefreshMutation,
  useRegisterMutation,
} from "./queries";
import type { LoginInput, RegisterInput, User } from "./types";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export type AuthContextValue = {
  user: User | null;
  status: AuthStatus;
  login: (input: LoginInput) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  /** Renueva la sesion con el refresh token; deja el estado en unauthenticated si falla. */
  refresh: () => Promise<User | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Estado de sesion sobre TanStack Query (`authKeys.me`); expone `useAuth` a la UI. */
export function AuthProvider({ children, initialUser }: { children: ReactNode; initialUser?: User | null }) {
  const me = useQuery({ ...meQueryOptions, ...(initialUser ? { initialData: initialUser } : {}) });
  const loginM = useLoginMutation();
  const registerM = useRegisterMutation();
  const logoutM = useLogoutMutation();
  const refreshM = useRefreshMutation();

  const user = me.data ?? null;
  const status: AuthStatus = me.isPending ? "loading" : user ? "authenticated" : "unauthenticated";

  const { mutateAsync: login } = loginM;
  const { mutateAsync: register } = registerM;
  const { mutateAsync: logoutAsync } = logoutM;
  const { mutateAsync: refreshAsync } = refreshM;
  const logout = useCallback(async () => {
    await logoutAsync();
  }, [logoutAsync]);
  const refresh = useCallback(() => refreshAsync().catch(() => null), [refreshAsync]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, register, logout, refresh }),
    [user, status, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  return ctx;
}
