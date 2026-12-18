import type { OrganizationDto } from "@agent-core/app-api-client";
import { OrganizationDtoRoleEnum } from "@agent-core/app-api-client";

export type Organization = OrganizationDto;

/** Escritura (editar/archivar la organizacion, gestionar el equipo): solo owner y admin; el resto lee. */
export const canWrite = (role: Organization["role"] | undefined) =>
  role === OrganizationDtoRoleEnum.Owner || role === OrganizationDtoRoleEnum.Admin;
