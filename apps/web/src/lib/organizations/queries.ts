"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApis } from "@/lib/http/client";

export const organizationKeys = {
  all: ["organizations"] as const,
  list: () => [...organizationKeys.all, "list"] as const,
};

export function useOrganizations() {
  return useQuery({
    queryKey: organizationKeys.list(),
    queryFn: async () => (await getApis().organizations.listOrganizations()).data,
  });
}

export function useCreateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      (await getApis().organizations.createOrganization({ createOrganizationDto: { name } })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.all }),
  });
}

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id: string; name?: string; archived?: boolean }) =>
      (await getApis().organizations.updateOrganization({ organizationId: id, updateOrganizationDto: body })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: organizationKeys.all }),
  });
}
