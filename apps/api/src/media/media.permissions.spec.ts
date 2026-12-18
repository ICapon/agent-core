import { DOCUMENT_KINDS, Role } from '../database/entities';
import { canManageMedia, visibleKinds } from './media.permissions';

describe('media permissions', () => {
  it('owner and admin manage every kind', () => {
    for (const r of [Role.owner, Role.admin]) {
      expect(canManageMedia(r, 'marketing_post')).toBe(true);
      expect(canManageMedia(r, 'finance_receipt')).toBe(true);
      for (const k of DOCUMENT_KINDS) expect(canManageMedia(r, k)).toBe(true);
      expect(visibleKinds(r)).toBeNull();
    }
  });
  it('approver and proposer touch finance receipts and document kinds only', () => {
    for (const r of [Role.approver, Role.proposer]) {
      expect(canManageMedia(r, 'finance_receipt')).toBe(true);
      for (const k of DOCUMENT_KINDS) expect(canManageMedia(r, k)).toBe(true);
      expect(canManageMedia(r, 'marketing_post')).toBe(false);
      expect(canManageMedia(r, 'menu_item')).toBe(false);
      expect(visibleKinds(r)).toEqual(['finance_receipt']);
    }
  });
  it('viewer has no access', () => {
    expect(canManageMedia(Role.viewer, 'finance_receipt')).toBe(false);
    for (const k of DOCUMENT_KINDS) expect(canManageMedia(Role.viewer, k)).toBe(false);
    expect(visibleKinds(Role.viewer)).toEqual([]);
  });
});
