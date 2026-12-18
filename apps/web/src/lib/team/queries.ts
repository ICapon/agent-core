"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateInvitationDtoRoleEnum, UpdateMemberRoleDtoRoleEnum } from "@agent-core/app-api-client";
import { organizationKeys } from "@/lib/organizations/queries";
import { getApis } from "@/lib/http/client";
import type { Role } from "./permissions";

export const teamKeys = {
  all: ["team"] as const,
  members: (orgId: string) => [...teamKeys.all, "members", orgId] as const,
  invitations: (orgId: string) => [...teamKeys.all, "invitations", orgId] as const,
  preview: (token: string) => [...teamKeys.all, "preview", token] as const,
};

export function useMembers(orgId: string, enabled = true) {
  return useQuery({
    queryKey: teamKeys.members(orgId),
    queryFn: async () => (await getApis().members.listMembers({ organizationId: orgId })).data,
    enabled,
  });
}

/** `enabled` = false para roles que no pueden invitar (el backend responde 403). */
export function useInvitations(orgId: string, enabled = true) {
  return useQuery({
    queryKey: teamKeys.invitations(orgId),
    queryFn: async () => (await getApis().invitations.listInvitations({ organizationId: orgId })).data.items,
    enabled,
  });
}

export function useChangeMemberRole(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: Role }) =>
      (
        await getApis().members.changeMemberRole({
          organizationId: orgId,
          userId,
          updateMemberRoleDto: { role: role as UpdateMemberRoleDtoRoleEnum },
        })
      ).data,
    // el servidor es la autoridad: refresca tambien tras un error
    onSettled: () => qc.invalidateQueries({ queryKey: teamKeys.members(orgId) }),
  });
}

export function useRemoveMember(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      await getApis().members.removeMember({ organizationId: orgId, userId });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: teamKeys.members(orgId) }),
  });
}

export function useCreateInvitation(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ email, role }: { email: string; role: Exclude<Role, "owner"> }) =>
      (
        await getApis().invitations.createInvitation({
          organizationId: orgId,
          createInvitationDto: { email, role: role as CreateInvitationDtoRoleEnum },
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKeys.invitations(orgId) }),
  });
}

export function useRevokeInvitation(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string) => {
      await getApis().invitations.revokeInvitation({ organizationId: orgId, invitationId });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: teamKeys.invitations(orgId) }),
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: teamKeys.preview(token),
    queryFn: async () => (await getApis().invitations.previewInvitation({ token })).data,
    retry: false,
  });
}

/** Aceptar crea una membresia: invalida clientes (nueva organizacion) y equipo; el usuario de la sesion no cambia. */
export function useAcceptInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (token: string) => (await getApis().invitations.acceptInvitation({ token })).data,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: organizationKeys.all }),
        qc.invalidateQueries({ queryKey: teamKeys.all }),
      ]);
    },
  });
}
