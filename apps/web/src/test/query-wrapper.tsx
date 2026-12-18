import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

/** QueryClient de test: sin cache entre tests ni reintentos. */
export const createTestQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });

export function queryWrapper(client: QueryClient = createTestQueryClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

export function renderWithClient(ui: ReactElement, options?: Omit<RenderOptions, "wrapper"> & { client?: QueryClient }) {
  const client = options?.client ?? createTestQueryClient();
  return { client, ...render(ui, { ...options, wrapper: queryWrapper(client) }) };
}

