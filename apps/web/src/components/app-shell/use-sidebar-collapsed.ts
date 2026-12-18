"use client";

import { useCallback, useSyncExternalStore } from "react";

export const SIDEBAR_COLLAPSED_KEY = "agent_core.sidebarCollapsed";

const listeners = new Set<() => void>();
// Respaldo en memoria cuando localStorage no esta disponible
let memory = false;

function read(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return memory;
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

/**
 * Preferencia de colapso de la sidebar. En servidor/hidratacion es `false` (getServerSnapshot) y pasa al valor
 * guardado tras montar, evitando errores de hidratacion. localStorage siempre con try/catch.
 */
export function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);

  const toggle = useCallback(() => {
    const next = !read();
    memory = next;
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      /* sin persistencia */
    }
    listeners.forEach((l) => l());
  }, []);

  return { collapsed, toggle };
}
