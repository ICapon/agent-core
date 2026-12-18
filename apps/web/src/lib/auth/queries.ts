"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";
import { isUnauthorized } from "@/lib/http/errors";
import type { LoginInput, RegisterInput, User } from "./types";

export const authKeys = {
  all: ["auth"] as const,
  me: () => [...authKeys.all, "me"] as const,
};

export const fetchMe = async (): Promise<User> => (await getApis().auth.getCurrentUser()).data;
let inflightRefresh: Promise<User> | null = null;
/**
 * Un unico refresh en vuelo: el refresh token rota en cada uso y el backend trata la reutilizacion de uno
 * ya rotado como robo (revoca todas las sesiones). Las llamadas concurrentes comparten la misma peticion.
 */
const fetchRefresh = (): Promise<User> =>
  (inflightRefresh ??= getApis()
    .auth.refresh()
    .then((r) => r.data)
    .finally(() => {
      inflightRefresh = null;
    }));

/** Ejecuta `call`; ante un 401 intenta un unico refresh y reintenta una vez. */
export async function withRefresh<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (!isUnauthorized(e)) throw e;
    await fetchRefresh();
    return call();
  }
}

/** Sesion actual (null = sin sesion). Cualquier fallo de hidratacion equivale a "sin sesion". */
export const meQueryOptions = {
  queryKey: authKeys.me(),
  queryFn: (): Promise<User | null> => withRefresh(fetchMe).catch(() => null),
  retry: false,
  staleTime: Infinity,
};

/** Tras login/registro/refresh: fija el usuario y descarta el cache de otras features (otro usuario). */
function useSetSession() {
  const qc = useQueryClient();
  return (user: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== authKeys.all[0] });
    qc.setQueryData(authKeys.me(), user);
  };
}

export function useLoginMutation() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: async (input: LoginInput) => (await getApis().auth.login({ loginDto: input })).data,
    onSuccess: setSession,
  });
}

export function useRegisterMutation() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: async (input: RegisterInput) => (await getApis().auth.register({ registerDto: input })).data,
    onSuccess: setSession,
  });
}

export function useRefreshMutation() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: fetchRefresh, onSuccess: setSession, onError: () => setSession(null) });
}

export function useLogoutMutation() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: async () => {
      await getApis().auth.logout();
    },
    onSettled: () => setSession(null),
  });
}
