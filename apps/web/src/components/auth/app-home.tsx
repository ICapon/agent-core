"use client";

import { ClientsConsole } from "@/components/clients/clients-console";
import { useAuth } from "@/lib/auth/auth-context";

/** Home privada: consola de restaurantes/clientes (el shell provee `<main>`). */
export function AppHome() {
  const { user } = useAuth();
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Hola, {user?.name}</h1>
      <ClientsConsole />
    </div>
  );
}
