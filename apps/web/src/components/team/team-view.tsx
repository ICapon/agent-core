"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrganizations } from "@/lib/organizations/queries";
import { inviteLink } from "@/lib/team/invite-link";
import { assignableRoles, canInvite, canManageRole, invitableRoles, ROLE_LABEL, type Role } from "@/lib/team/permissions";
import {
  useChangeMemberRole,
  useCreateInvitation,
  useInvitations,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
} from "@/lib/team/queries";
import type { CreatedInvitation, Invitation, Member } from "@/lib/team/types";
import { NativeSelect } from "@/components/ui/native-select";

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);


function RoleSelect({ label, value, roles, onChange, disabled }: { label: string; value: Role; roles: readonly Role[]; onChange: (r: Role) => void; disabled?: boolean }) {
  return (
    <NativeSelect aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Role)}>
      {roles.map((r) => (
        <option key={r} value={r}>{ROLE_LABEL[r]}</option>
      ))}
    </NativeSelect>
  );
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
// en movil cada fila se apila como tarjeta (el encabezado se oculta)
const rowClass = "hover:bg-transparent max-sm:flex max-sm:flex-col max-sm:gap-2 max-sm:px-4 max-sm:py-3";
const cellClass = "px-4 py-3 max-sm:p-0";

/** Seccion Equipo de la organizacion: miembros, invitaciones pendientes e invitar. Los controles siguen al rol; el servidor decide. */
export function TeamView() {
  const orgId = String(useParams<{ id: string }>().id);
  const router = useRouter();
  const orgs = useOrganizations();
  const org = orgs.data?.find((o) => o.id === orgId);
  const role: Role | undefined = org?.role;
  const canInviteHere = canInvite(role);
  const membersQuery = useMembers(orgId, !!org);
  const invitationsQuery = useInvitations(orgId, !!org && canInviteHere);
  const members: Member[] = membersQuery.data ?? [];
  const invitations: Invitation[] = invitationsQuery.data ?? [];
  const changeRoleMut = useChangeMemberRole(orgId);
  const removeMut = useRemoveMember(orgId);
  const createMut = useCreateInvitation(orgId);
  const revokeMut = useRevokeInvitation(orgId);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [email, setEmail] = useState("");
  const [chosenRole, setChosenRole] = useState<Exclude<Role, "owner">>("viewer");

  const invitable = role ? invitableRoles(role) : [];
  // el rol elegido debe ser uno que el actor pueda invitar; si no, el mas bajo disponible
  const inviteRole = (invitable.includes(chosenRole) ? chosenRole : (invitable[invitable.length - 1] ?? chosenRole)) as Exclude<Role, "owner">;

  const loadError = orgs.error ?? membersQuery.error ?? invitationsQuery.error;
  useEffect(() => {
    if (loadError) toast.error(errMsg(loadError, "No se pudo cargar el equipo"));
  }, [loadError]);

  async function changeRole(m: Member, next: Role) {
    try {
      await changeRoleMut.mutateAsync({ userId: m.user_id, role: next });
    } catch (e) {
      toast.error(errMsg(e, "No se pudo cambiar el rol"));
    }
  }

  async function remove(m: Member) {
    const self = m.is_self;
    const ok = window.confirm(self ? `¿Salir de ${org?.name}?` : `¿Quitar a ${m.name || m.email} del equipo?`);
    if (!ok) return;
    try {
      await removeMut.mutateAsync(m.user_id);
      if (self) router.push("/app");
    } catch (e) {
      toast.error(errMsg(e, "No se pudo quitar al miembro"));
    }
  }

  async function invite(ev: FormEvent) {
    ev.preventDefault();
    if (!email.trim()) return;
    try {
      setCreated(await createMut.mutateAsync({ email: email.trim(), role: inviteRole }));
      setEmail("");
    } catch (e) {
      toast.error(errMsg(e, "No se pudo crear la invitación"));
    }
  }

  async function revoke(inv: Invitation) {
    try {
      await revokeMut.mutateAsync(inv.id);
      if (created?.id === inv.id) setCreated(null);
    } catch (e) {
      toast.error(errMsg(e, "No se pudo revocar la invitación"));
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar; selecciónalo y cópialo manualmente");
    }
  }

  const createdLink = created?.token ? inviteLink(created.token) : "";

  if (orgs.isError) return <p role="alert" className="text-muted">No se pudo cargar el equipo.</p>;
  if (orgs.isPending) return <p className="text-muted">Cargando…</p>;
  if (!org) return <p className="text-muted">Cliente no encontrado.</p>;
  if (membersQuery.isError) return <p role="alert" className="text-muted">No se pudo cargar el equipo.</p>;
  if (membersQuery.isPending) return <p className="text-muted">Cargando…</p>;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/app" className="text-sm text-muted hover:text-fg">← Volver</Link>
        <h2 className="mt-2 text-xl font-semibold">Equipo · {org.name}</h2>
        <p className="text-sm text-muted">Tu rol: {ROLE_LABEL[org.role]}</p>
      </div>

      <section aria-labelledby="members-title" className="space-y-3">
        <h3 id="members-title" className="font-semibold">Miembros</h3>
        <div className="rounded-2xl border border-line" data-testid="members-table">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent max-sm:hidden">
                <TableHead className="px-4">Miembro</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead>Se unió</TableHead>
                <TableHead className="px-4 text-right"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => {
                const options = role ? assignableRoles(role, m.role, m.is_self) : [];
                const canRemove = m.is_self || (role ? canManageRole(role, m.role) : false);
                return (
                  <TableRow key={m.user_id} className={rowClass}>
                    <TableCell className={`${cellClass} whitespace-normal`}>
                      <p className="font-medium">
                        {m.name || m.email}
                        {m.is_self && <span className="ml-2 text-sm font-normal text-muted">(tú)</span>}
                      </p>
                      <p className="text-sm font-normal text-muted">{m.email}</p>
                    </TableCell>
                    <TableCell className="max-sm:p-0">
                      {options.length ? (
                        <RoleSelect label={`Rol de ${m.name || m.email}`} value={m.role} roles={options} onChange={(r) => void changeRole(m, r)} disabled={changeRoleMut.isPending} />
                      ) : (
                        <span className="text-sm text-muted">{ROLE_LABEL[m.role]}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted max-sm:p-0 max-sm:text-xs"><time dateTime={m.joined_at}>{fmtDate(m.joined_at)}</time></TableCell>
                    <TableCell className="px-4 text-right max-sm:-ml-3 max-sm:p-0 max-sm:text-left">
                      {canRemove && (
                        <Button type="button" variant="ghost" size="sm" aria-label={m.is_self ? "Salir de la organización" : `Quitar a ${m.name || m.email}`} disabled={removeMut.isPending} onClick={() => void remove(m)}>
                          {m.is_self ? "Salir" : "Quitar"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      {canInviteHere && (
        <section aria-labelledby="invite-title" className="space-y-3">
          <h3 id="invite-title" className="font-semibold">Invitar</h3>
          <form onSubmit={invite} className="flex flex-wrap items-center gap-2">
            <Input type="email" aria-label="Email del invitado" placeholder="correo@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} className="max-w-xs" />
            <RoleSelect label="Rol de la invitación" value={inviteRole} roles={invitable} onChange={(r) => setChosenRole(r as Exclude<Role, "owner">)} />
            <Button type="submit" disabled={createMut.isPending}>Invitar</Button>
          </form>

          {created && (
            <div role="status" className="space-y-2 rounded-2xl border border-line p-4">
              <p className="text-sm">
                Invitación creada para <strong>{created.email}</strong>. Comparte este enlace: <strong>solo se muestra ahora</strong>.
              </p>
              <div className="flex gap-2">
                <Input readOnly aria-label="Enlace de invitación" value={createdLink} onFocus={(e) => e.currentTarget.select()} />
                <Button type="button" onClick={() => void copy(createdLink)}>Copiar enlace</Button>
                <Button type="button" variant="ghost" onClick={() => setCreated(null)}>Cerrar</Button>
              </div>
            </div>
          )}

          <h3 className="pt-2 font-semibold">Invitaciones pendientes</h3>
          {invitations.length === 0 ? (
            <p className="text-sm text-muted">No hay invitaciones pendientes.</p>
          ) : (
            <div className="rounded-2xl border border-line" data-testid="invitations-table">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent max-sm:hidden">
                    <TableHead className="px-4">Email</TableHead>
                    <TableHead>Rol</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead className="px-4 text-right"><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitations.map((i) => (
                    <TableRow key={i.id} className={rowClass}>
                      <TableCell className={`${cellClass} font-medium`}>{i.email}</TableCell>
                      <TableCell className="text-muted max-sm:p-0 max-sm:text-sm">{ROLE_LABEL[i.role]}</TableCell>
                      <TableCell className="text-muted max-sm:p-0 max-sm:text-xs"><span className="sm:hidden">vence </span><time dateTime={i.expires_at}>{fmtDate(i.expires_at)}</time></TableCell>
                      <TableCell className="px-4 text-right max-sm:-ml-3 max-sm:p-0 max-sm:text-left">
                        {role && invitable.includes(i.role) && (
                          <Button type="button" variant="ghost" size="sm" aria-label={`Revocar invitación a ${i.email}`} disabled={revokeMut.isPending} onClick={() => void revoke(i)}>
                            Revocar
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
