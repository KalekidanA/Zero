import { describe, expect, it } from 'vitest';
import { nextDueDate, sortAccounts } from './accountSort';
import { debt } from './debt/testUtils';
import type { Account } from './types';

describe('nextDueDate', () => {
  it('before / on / after the due day', () => {
    expect(nextDueDate(15, '2026-11-10')).toBe('2026-11-15');
    expect(nextDueDate(15, '2026-11-15')).toBe('2026-11-15');
    expect(nextDueDate(15, '2026-11-16')).toBe('2026-12-15');
  });
  it('rolls over month ends and Dec → Jan', () => {
    expect(nextDueDate(5, '2026-01-31')).toBe('2026-02-05');
    expect(nextDueDate(28, '2028-02-29')).toBe('2028-03-28');
    expect(nextDueDate(3, '2026-12-29')).toBe('2027-01-03');
  });
  it('no due day → null; out of range throws', () => {
    expect(nextDueDate(null, '2026-11-10')).toBeNull();
    expect(nextDueDate(undefined, '2026-11-10')).toBeNull();
    expect(() => nextDueDate(31, '2026-11-10')).toThrow();
  });
});

describe('sortAccounts', () => {
  const today = '2026-11-29';
  const cash: Account = { ...debt({ id: 'chk', kind: 'checking', balance_snapshot: 50_000, name: 'checking' }) };
  const a = debt({ id: 'a', name: 'Alpha', kind: 'credit_card', balance_snapshot: 100_000, apr: 0.2, due_day: 5 });   // Dec 5
  const b = debt({ id: 'b', name: 'bravo', kind: 'credit_card', balance_snapshot: 300_000, apr: 0.1, due_day: 1 });   // Dec 1
  const c = debt({ id: 'c', name: 'Charlie', kind: 'auto_loan', balance_snapshot: 200_000, apr: 0.3 });                 // no due day
  const d = debt({ id: 'd', name: 'Delta', kind: 'personal_loan', balance_snapshot: 400_000, apr: 0.1 });              // no due day
  const ids = (xs: Account[]) => xs.map((x) => x.id);
  const all = [cash, a, b, c, d];

  it('due_soonest: soonest first, then no-due accounts by balance high → low', () => {
    expect(ids(sortAccounts(all, 'due_soonest', today))).toEqual(['b', 'a', 'd', 'c', 'chk']);
  });
  it('balance_desc / balance_asc', () => {
    expect(ids(sortAccounts(all, 'balance_desc', today))).toEqual(['d', 'b', 'c', 'a', 'chk']);
    expect(ids(sortAccounts(all, 'balance_asc', today))).toEqual(['chk', 'a', 'c', 'b', 'd']);
  });
  it('apr_desc: no APR last; ties keep input order (stable)', () => {
    expect(ids(sortAccounts(all, 'apr_desc', today))).toEqual(['c', 'a', 'b', 'd', 'chk']);
  });
  it('interest_desc: monthly interest high → low, non-debts last', () => {
    // c: 200k×30%/12 = 5,000 · d: 400k×10%/12 ≈ 3,333 · a and b are cards (daily interest) ≈ 1,667 / 2,500.
    expect(ids(sortAccounts(all, 'interest_desc', today))).toEqual(['c', 'd', 'b', 'a', 'chk']);
  });
  it('name_asc is case-insensitive', () => {
    expect(ids(sortAccounts(all, 'name_asc', today))).toEqual(['a', 'b', 'c', 'chk', 'd']);
  });
  it('does not mutate the input', () => {
    const copy = [...all];
    sortAccounts(all, 'balance_asc', today);
    expect(all).toEqual(copy);
  });
});
