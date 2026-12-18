import { Role } from '../database/entities';
import { canAccessDocuments, canAssignCategory, canDeleteDocument, canEditDocument, canViewDocument } from './documents.permissions';

const ME = 'user-me';
const OTHER = 'user-other';

describe('documents permissions', () => {
  it('owner and admin can do everything, including sensitive categories', () => {
    for (const r of [Role.owner, Role.admin]) {
      for (const category of ['payroll', 'bank_statement', 'supplier_invoice', null] as const) {
        const d = { category, createdBy: OTHER };
        expect(canViewDocument(r, ME, d)).toBe(true);
        expect(canEditDocument(r, ME, d)).toBe(true);
        expect(canDeleteDocument(r, ME, d)).toBe(true);
        expect(canAssignCategory(r, category)).toBe(true);
      }
    }
  });

  it('approver and proposer see non-sensitive categorized documents and their own uncategorized ones', () => {
    for (const r of [Role.approver, Role.proposer]) {
      expect(canAccessDocuments(r)).toBe(true);
      expect(canViewDocument(r, ME, { category: 'supplier_invoice', createdBy: OTHER })).toBe(true);
      expect(canViewDocument(r, ME, { category: null, createdBy: ME })).toBe(true);
      expect(canViewDocument(r, ME, { category: null, createdBy: OTHER })).toBe(false);
      expect(canViewDocument(r, ME, { category: 'payroll', createdBy: ME })).toBe(false);
      expect(canViewDocument(r, ME, { category: 'bank_statement', createdBy: OTHER })).toBe(false);
    }
  });

  it('capture roles edit what they see (non sensitive) but cannot assign sensitive categories', () => {
    const r = Role.proposer;
    expect(canEditDocument(r, ME, { category: 'contract', createdBy: OTHER })).toBe(true);
    expect(canEditDocument(r, ME, { category: null, createdBy: ME })).toBe(true);
    expect(canEditDocument(r, ME, { category: null, createdBy: OTHER })).toBe(false);
    expect(canEditDocument(r, ME, { category: 'payroll', createdBy: ME })).toBe(false);
    expect(canAssignCategory(r, 'payroll')).toBe(false);
    expect(canAssignCategory(r, 'bank_statement')).toBe(false);
    expect(canAssignCategory(r, 'other')).toBe(true);
    expect(canAssignCategory(r, null)).toBe(true);
  });

  it('capture roles only delete their own non-sensitive documents', () => {
    const r = Role.approver;
    expect(canDeleteDocument(r, ME, { category: 'contract', createdBy: ME })).toBe(true);
    expect(canDeleteDocument(r, ME, { category: 'contract', createdBy: OTHER })).toBe(false);
    expect(canDeleteDocument(r, ME, { category: 'payroll', createdBy: ME })).toBe(false);
  });

  it('viewer gets nothing', () => {
    expect(canAccessDocuments(Role.viewer)).toBe(false);
    expect(canViewDocument(Role.viewer, ME, { category: 'other', createdBy: ME })).toBe(false);
    expect(canEditDocument(Role.viewer, ME, { category: 'other', createdBy: ME })).toBe(false);
    expect(canDeleteDocument(Role.viewer, ME, { category: 'other', createdBy: ME })).toBe(false);
  });
});
