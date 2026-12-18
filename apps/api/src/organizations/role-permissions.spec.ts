import { Role } from '../database/entities';
import {
  canAssignRole,
  canInviteWithRole,
  canManageRole,
} from './role-permissions';

const R = [Role.owner, Role.admin, Role.approver, Role.proposer, Role.viewer];
const { owner, admin, approver, proposer, viewer } = Role;

// Filas = actor; columnas = objetivo/rol en el orden de R.
const MANAGE: Record<Role, Role[]> = {
  [owner]: [owner, admin, approver, proposer, viewer],
  [admin]: [approver, proposer, viewer],
  [approver]: [],
  [proposer]: [],
  [viewer]: [],
};
const INVITE: Record<Role, Role[]> = {
  [owner]: [admin, approver, proposer, viewer],
  [admin]: [approver, proposer, viewer],
  [approver]: [],
  [proposer]: [],
  [viewer]: [],
};

describe('role-permissions', () => {
  describe.each(R)('actor %s', (actor) => {
    it.each(R)('canManageRole(%s) vs objetivo', (target) => {
      expect(canManageRole(actor, target)).toBe(MANAGE[actor].includes(target));
    });
    it.each(R)('canInviteWithRole con rol %s', (role) => {
      expect(canInviteWithRole(actor, role)).toBe(INVITE[actor].includes(role));
    });
  });

  it('nadie puede invitar como owner', () => {
    for (const a of R) expect(canInviteWithRole(a, owner)).toBe(false);
  });

  describe('canAssignRole (125 combinaciones, actor distinto del objetivo)', () => {
    for (const actor of R)
      for (const current of R)
        for (const next of R) {
          const expected =
            canManageRole(actor, current) &&
            (actor === owner ? true : canManageRole(actor, next));
          it(`${actor}: ${current} -> ${next} = ${expected}`, () => {
            expect(canAssignRole(actor, current, next)).toBe(expected);
          });
        }
  });

  it('nadie cambia su propio rol', () => {
    for (const a of R)
      for (const n of R) expect(canAssignRole(a, a, n, true)).toBe(false);
  });

  it('owner puede promover a owner a un miembro existente; admin no', () => {
    expect(canAssignRole(owner, viewer, owner)).toBe(true);
    expect(canAssignRole(admin, viewer, owner)).toBe(false);
    expect(canAssignRole(admin, viewer, admin)).toBe(false);
    expect(canAssignRole(admin, admin, viewer)).toBe(false);
    expect(canAssignRole(admin, owner, viewer)).toBe(false);
  });
});
