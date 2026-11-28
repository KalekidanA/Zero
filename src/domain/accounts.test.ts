import { describe, expect, it } from 'vitest';
import { accountGroup, live, newAccount, reconcileAccount, softDelete, upsertRecord, validateAccount } from './accounts';

const now = new Date('2026-11-28T12:00:00.000Z');
const later = new Date('2026-11-29T12:00:00.000Z');

describe('accounts', () => {
  it('groups kinds for the Money tab', () => {
    expect(accountGroup('savings')).toBe('Cash');
    expect(accountGroup('credit_card')).toBe('Cards');
    expect(accountGroup('mortgage')).toBe('Loans & Mortgage');
    expect(accountGroup('heloc')).toBe('Loans & Mortgage');
    expect(accountGroup('retirement')).toBe('Investments');
  });

  it('upsert inserts, replaces and stamps updated_at; softDelete tombstones', () => {
    const a = { ...newAccount('checking', '2026-11-28', now, 'a1'), name: 'Chk' };
    let list = upsertRecord([], a, now);
    expect(list).toHaveLength(1);
    list = upsertRecord(list, { ...a, name: 'Checking' }, later);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Checking', updated_at: later.toISOString() });
    list = softDelete(list, 'a1', later);
    expect(list[0]!.deleted_at).toBe(later.toISOString());
    expect(live(list)).toEqual([]);
  });

  it('reconcile resets the snapshot', () => {
    const a = { ...newAccount('credit_card', '2026-10-01', now, 'c'), balance_snapshot: 100_00 };
    const r = reconcileAccount(a, 123_45, '2026-11-15', later);
    expect(r).toMatchObject({ balance_snapshot: 123_45, snapshot_date: '2026-11-15', updated_at: later.toISOString() });
    expect(() => reconcileAccount(a, 1.5, '2026-11-15')).toThrow();
    expect(() => reconcileAccount(a, 1, '11/15/2026')).toThrow();
  });

  it('validates', () => {
    const card = newAccount('credit_card', '2026-11-28', now, 'c');
    expect(validateAccount(card)).toEqual(expect.arrayContaining(['Name is required.', 'APR is required for debts (enter 0 if none).']));
    expect(validateAccount({ ...card, name: 'V', apr: 0.2, promo_apr: 0 })).toContain('Promo APR needs both a rate and an end date.');
    expect(validateAccount({ ...card, name: 'V', apr: 0.2, due_day: 31 })).toContain('Statement/due day must be 1–28.');
    expect(validateAccount({ ...card, name: 'V', apr: 0.2, balance_snapshot: -5 })).toContain('Enter debts as the positive amount owed.');
    expect(validateAccount({ ...card, name: 'V', apr: 0.2 })).toEqual([]);
  });
});
