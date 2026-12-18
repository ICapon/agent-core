"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { isMetaUnavailable, useDisconnectMeta, useMetaConnection, useSelectMetaAssets, useStartMetaConnection } from "@/lib/meta/queries";
import { useActiveOrganization } from "@/lib/organizations/active-organization";

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const KIND_LABEL = { page: "Página de Facebook", instagram_account: "Cuenta de Instagram", ad_account: "Cuenta publicitaria" } as const;
const KINDS = ["page", "instagram_account", "ad_account"] as const;

/** Tarjeta "Conectar Facebook/Instagram": inicia el login de Meta, muestra los activos y deja elegir cuáles usa Agent Core. */
export function MetaCard() {
  const { organizationId } = useActiveOrganization();
  const params = useSearchParams();
  const conn = useMetaConnection(organizationId);
  const start = useStartMetaConnection(organizationId);
  const select = useSelectMetaAssets(organizationId);
  const disconnect = useDisconnectMeta(organizationId);
  const result = params.get("platform") === "meta" ? params.get("result") : null;

  useEffect(() => {
    if (result === "ok") toast.success("Meta conectado");
    else if (result === "error") toast.error("No se pudo conectar Meta. Intenta de nuevo.");
  }, [result]);

  function connect() {
    start.mutate(undefined, {
      onSuccess: (r) => window.location.assign(r.authorize_url),
      onError: (e) => toast.error(isMetaUnavailable(e) ? "Meta no está disponible en este entorno" : errMsg(e, "No se pudo iniciar la conexión")),
    });
  }

  function pick(kind: (typeof KINDS)[number], assetId: string) {
    const current = conn.data?.assets ?? [];
    const ids = current.filter((a) => a.selected && a.kind !== kind).map((a) => a.id);
    if (assetId) ids.push(assetId);
    select.mutate(ids, { onError: (e) => toast.error(errMsg(e, "No se pudo guardar la selección")) });
  }

  function remove() {
    if (!window.confirm("¿Desconectar Meta? Se borrarán los permisos guardados de esta organización.")) return;
    disconnect.mutate(undefined, {
      onSuccess: () => toast.success("Meta desconectado"),
      onError: (e) => toast.error(errMsg(e, "No se pudo desconectar Meta")),
    });
  }

  const connectButton = (label: string) => (
    <Button type="button" onClick={connect} disabled={start.isPending || conn.data?.configured === false}>
      {start.isPending ? "Redirigiendo…" : label}
    </Button>
  );

  let body: React.ReactNode;
  if (!organizationId) {
    body = <p className="text-sm text-muted">No hay una organización activa.</p>;
  } else if (conn.isLoading) {
    body = <Skeleton className="h-10 w-full" aria-label="Cargando" />;
  } else if (conn.isError) {
    body = (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">No se pudo cargar el estado de Meta.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => conn.refetch()}>Reintentar</Button>
      </div>
    );
  } else if (conn.data?.status === "connected") {
    const assets = conn.data.assets;
    body = (
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge>Conectado</Badge>
          <Button type="button" variant="outline" size="sm" onClick={remove} disabled={disconnect.isPending}>
            {disconnect.isPending ? "Desconectando…" : "Desconectar"}
          </Button>
        </div>
        {KINDS.map((kind) => {
          const options = assets.filter((a) => a.kind === kind);
          if (!options.length) return null;
          const selected = options.find((a) => a.selected)?.id ?? "";
          return (
            <label key={kind} className="block space-y-1">
              <span className="font-medium">{KIND_LABEL[kind]}</span>
              <select
                className="block w-full rounded-md border border-border bg-background p-2"
                value={selected}
                disabled={select.isPending}
                onChange={(e) => pick(kind, e.target.value)}
              >
                <option value="">Ninguna</option>
                {options.map((a) => (
                  <option key={a.id} value={a.id}>{kind === "instagram_account" ? `@${a.name}` : a.name}</option>
                ))}
              </select>
            </label>
          );
        })}
        {assets.length === 0 && <p className="text-muted">Meta no devolvió Páginas ni cuentas. Revisa los permisos concedidos y vuelve a conectar.</p>}
      </div>
    );
  } else {
    body = (
      <div className="space-y-3">
        {conn.data?.status === "error" && conn.data.last_error && (
          <p role="alert" className="text-sm text-destructive">{conn.data.last_error}</p>
        )}
        {conn.data?.configured === false && <p className="text-sm text-muted">La integración con Meta no está disponible en este entorno.</p>}
        {connectButton(conn.data?.status === "error" ? "Reintentar conexión" : "Conectar Facebook e Instagram")}
      </div>
    );
  }

  return (
    <Card aria-label="Meta">
      <CardHeader>
        <CardTitle>Facebook e Instagram</CardTitle>
        <CardDescription>Enlaza la Página, el Instagram y la cuenta de anuncios de esta organización.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">{body}</CardContent>
    </Card>
  );
}
