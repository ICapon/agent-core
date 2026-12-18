import { describe, expect, it } from "vitest";
import { assignableRoles, canInvite, canManageRole, invitableRoles, ROLES } from "./permissions";

describe("permisos de equipo (espejo del backend)", () => {
  it("owner gestiona a todos; admin solo a roles bajos; el resto a nadie", () => {
    for (const r of ROLES) expect(canManageRole("owner", r)).toBe(true);
    expect(ROLES.filter((r) => canManageRole("admin", r))).toEqual(["approver", "proposer", "viewer"]);
    for (const a of ["approver", "proposer", "viewer"] as const) {
      expect(ROLES.some((r) => canManageRole(a, r))).toBe(false);
    }
  });

  it("nunca se invita como owner; solo owner invita como admin", () => {
    for (const a of ROLES) expect(invitableRoles(a)).not.toContain("owner");
    expect(invitableRoles("owner")).toContain("admin");
    expect(invitableRoles("admin")).not.toContain("admin");
    expect(canInvite("owner") && canInvite("admin")).toBe(true);
    expect(canInvite("viewer") || canInvite(undefined)).toBe(false);
  });

  it("assignableRoles: nadie se cambia a si mismo; owner puede promover a owner; admin no toca owners/admins", () => {
    expect(assignableRoles("owner", "viewer", true)).toEqual([]);
    expect(assignableRoles("owner", "viewer", false)).toContain("owner");
    expect(assignableRoles("admin", "owner", false)).toEqual([]);
    expect(assignableRoles("admin", "admin", false)).toEqual([]);
    expect(assignableRoles("admin", "viewer", false)).toEqual(["approver", "proposer", "viewer"]);
    expect(assignableRoles("viewer", "viewer", false)).toEqual([]);
  });
});
