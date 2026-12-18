"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveRestaurant } from "@/lib/restaurants/active-restaurant";
import { isTelegramUnavailable, useCreateTelegramLinkToken, useDeleteTelegramLink, useTelegramLink } from "@/lib/telegram/queries";

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const fmt = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });

/** Tarjeta "Conectar Telegram": genera un deep link de un solo uso y refleja cuando el usuario toca /start. */
export function TelegramCard() {
  const { restaurantId } = useActiveRestaurant();
  const [token, setToken] = useState<{ deep_link: string; expires_at: string } | null>(null);
  const link = useTelegramLink(token !== null);
  const create = useCreateTelegramLinkToken();
  const remove = useDeleteTelegramLink();
  const linked = link.data?.linked === true;
  const pending = token !== null && !linked;

  function generate() {
    create.mutate(restaurantId ?? undefined, {
      onSuccess: (t) => setToken({ deep_link: t.deep_link, expires_at: t.expires_at }),
      onError: (e) =>
        toast.error(isTelegramUnavailable(e) ? "Telegram no está disponible en este entorno" : errMsg(e, "No se pudo generar el enlace")),
    });
  }

  function unlink() {
    if (!window.confirm("¿Desvincular tu cuenta de Telegram? Dejarás de usar el agente desde el bot.")) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        setToken(null);
        toast.success("Telegram desvinculado");
      },
      onError: (e) => toast.error(errMsg(e, "No se pudo desvincular Telegram")),
    });
  }

  let body: React.ReactNode;
  if (link.isLoading) {
    body = <Skeleton className="h-10 w-full" aria-label="Cargando" />;
  } else if (link.isError && isTelegramUnavailable(link.error)) {
    body = <p className="text-sm text-muted">La integración con Telegram no está disponible en este entorno.</p>;
  } else if (link.isError) {
    body = (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">No se pudo cargar el estado de Telegram.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => link.refetch()}>Reintentar</Button>
      </div>
    );
  } else if (linked) {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 text-sm">
          <div className="flex items-center gap-2">
            <Badge>Conectado</Badge>
            <span className="font-medium">{link.data?.telegram_username ? `@${link.data.telegram_username}` : "Cuenta de Telegram"}</span>
          </div>
          {link.data?.linked_at && <p className="text-muted">Vinculado el {fmt(link.data.linked_at)}</p>}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={unlink} disabled={remove.isPending}>
          {remove.isPending ? "Desvinculando…" : "Desvincular"}
        </Button>
      </div>
    );
  } else if (pending) {
    body = (
      <div className="space-y-3 text-sm">
        <p>Abre este enlace en Telegram y toca <strong>Iniciar</strong> (/start) para terminar la vinculación.</p>
        <a href={token.deep_link} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">
          {token.deep_link}
        </a>
        <p className="text-muted">Esperando confirmación… El enlace vence el {fmt(token.expires_at)} y solo sirve una vez.</p>
        <Button type="button" variant="outline" size="sm" onClick={generate} disabled={create.isPending}>
          Generar otro enlace
        </Button>
      </div>
    );
  } else {
    body = (
      <Button type="button" onClick={generate} disabled={create.isPending}>
        {create.isPending ? "Generando…" : "Conectar Telegram"}
      </Button>
    );
  }

  return (
    <Card aria-label="Telegram">
      <CardHeader>
        <CardTitle>Telegram</CardTitle>
        <CardDescription>Habla con el agente desde Telegram con tu cuenta de la plataforma.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {body}
        <p className="text-xs text-muted">
          Los chats con bots de Telegram no están cifrados de extremo a extremo. No envíes datos sensibles (contraseñas, datos bancarios o de clientes).
        </p>
      </CardContent>
    </Card>
  );
}
