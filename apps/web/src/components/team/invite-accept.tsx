"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth-context";
import { ApiError } from "@/lib/http/errors";
import { ROLE_LABEL } from "@/lib/team/permissions";
import { useAcceptInvitation, useInvitationPreview } from "@/lib/team/queries";

/** Pagina publica /invite/{token}: vista previa y aceptar. Sin sesion conserva el token via `?next=`. */
export function InviteAccept() {
  const token = String(useParams<{ token: string }>().token);
  const router = useRouter();
  const { status, user, logout } = useAuth();
  const { data: preview, isError: previewFailed } = useInvitationPreview(token);
  const acceptMut = useAcceptInvitation();
  const [acceptInvalid, setAcceptInvalid] = useState(false);
  const [wrongAccount, setWrongAccount] = useState(false);
  const invalid = previewFailed || acceptInvalid;

  const next = encodeURIComponent(`/invite/${token}`);

  async function accept() {
    try {
      const org = await acceptMut.mutateAsync(token);
      toast.success(`Te uniste a ${org.name}`);
      router.replace(`/app/organizations/${org.id}/team`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setWrongAccount(true);
      else if (e instanceof ApiError && (e.status === 404 || e.status === 410)) setAcceptInvalid(true);
      else if (e instanceof ApiError && e.status === 409) router.replace("/app");
      else toast.error(e instanceof Error ? e.message : "No se pudo aceptar la invitación");
    }
  }

  if (invalid) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Invitación no válida</h1>
        <p className="text-muted">El enlace no existe, venció, fue revocado o ya se usó. Pide una invitación nueva a quien te invitó.</p>
        <Button asChild variant="outline"><Link href="/app">Ir a la app</Link></Button>
      </div>
    );
  }
  if (!preview || status === "loading") return <p className="text-muted">Cargando…</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Te invitaron a {preview.organization_name}</h1>
      <p className="text-muted">
        Rol: <strong>{ROLE_LABEL[preview.role]}</strong> · vence {new Date(preview.expires_at).toLocaleDateString("es-MX")}
      </p>

      {status === "unauthenticated" ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">Inicia sesión o crea tu cuenta con el correo al que llegó la invitación.</p>
          <div className="flex gap-2">
            <Button asChild><Link href={`/login?next=${next}`}>Iniciar sesión</Link></Button>
            <Button asChild variant="outline"><Link href={`/register?next=${next}`}>Crear cuenta</Link></Button>
          </div>
        </div>
      ) : wrongAccount ? (
        <div className="space-y-2" role="alert">
          <p>Esta invitación es para otra cuenta. Estás con <strong>{user?.email}</strong>.</p>
          <Button type="button" variant="outline" onClick={() => void logout().then(() => router.replace(`/login?next=${next}&session=expired`))}>
            Cambiar de cuenta
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted">Entrarás como {user?.email}.</p>
          <Button type="button" disabled={acceptMut.isPending} onClick={() => void accept()}>Aceptar invitación</Button>
        </div>
      )}
    </div>
  );
}
