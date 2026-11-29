// Account records: create, update, soft-delete, reconcile — PLAN.md 1 (bug fix #2), 2, 8 (Money tab groups).
import { isISODate } from '../lib/date';
import { isCents } from '../lib/money';
import type { Account, AccountKind, BaseRecord, ISODate } from './types';
import { DEBT_KINDS } from './types';

export type AccountGroup = 'Cash' | 'Cards' | 'Loans & Mortgage' | 'Investments';
export const ACCOUNT_GROUPS: readonly AccountGroup[] = ['Cash', 'Cards', 'Loans & Mortgage', 'Investments'];

export const KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking', savings: 'Savings', cash: 'Cash', credit_card: 'Credit card',
  auto_loan: 'Auto loan', student_loan: 'Student loan', personal_loan: 'Personal loan', mortgage: 'Mortgage', heloc: 'HELOC',
  investment: 'Investment', retirement: 'Retirement',
};

export function accountGroup(kind: AccountKind): AccountGroup {
  if (kind === 'checking' || kind === 'savings' || kind === 'cash') return 'Cash';
  if (kind === 'credit_card') return 'Cards';
  if (kind === 'investment' || kind === 'retirement') return 'Investments';
  return 'Loans & Mortgage';
}

export const isDebtKind = (k: AccountKind) => DEBT_KINDS.includes(k);
export const isLoanKind = (k: AccountKind) => isDebtKind(k) && k !== 'credit_card';

export function newAccount(kind: AccountKind, asOf: ISODate, now: Date = new Date(), id: string = globalThis.crypto.randomUUID()): Account {
  return {
    id, updated_at: now.toISOString(), name: '', institution: '', is_business: false, kind,
    balance_snapshot: 0, snapshot_date: asOf,
  };
}

/** Insert or replace by id, stamping updated_at. */
export function upsertRecord<T extends BaseRecord>(list: T[], rec: T, now: Date = new Date()): T[] {
  const stamped = { ...rec, updated_at: now.toISOString() };
  const i = list.findIndex((r) => r.id === rec.id);
  if (i < 0) return [...list, stamped];
  const out = [...list];
  out[i] = stamped;
  return out;
}

/** Merge `patch` into the stored record with this id (no-op if missing), stamping updated_at. */
export function patchRecord<T extends BaseRecord>(list: T[], id: string, patch: Partial<T>, now: Date = new Date()): T[] {
  return list.map((r) => (r.id === id ? { ...r, ...patch, id, updated_at: now.toISOString() } : r));
}

/** Soft delete (tombstone) so Smart Merge won't bring it back. */
export function softDelete<T extends BaseRecord>(list: T[], id: string, now: Date = new Date()): T[] {
  const ts = now.toISOString();
  return list.map((r) => (r.id === id ? { ...r, deleted_at: ts, updated_at: ts } : r));
}

export const live = <T extends BaseRecord>(list: T[]): T[] => list.filter((r) => !r.deleted_at);

/** Reset the snapshot to the real statement balance (PLAN 1, fix #2). */
export function reconcileAccount(a: Account, balance: number, date: ISODate, now: Date = new Date()): Account {
  if (!isCents(balance)) throw new RangeError('balance must be integer cents');
  if (!isISODate(date)) throw new RangeError('date must be YYYY-MM-DD');
  return { ...a, balance_snapshot: balance, snapshot_date: date, updated_at: now.toISOString() };
}

/** Field problems to show before saving; empty when valid. */
export function validateAccount(a: Account): string[] {
  const e: string[] = [];
  if (!a.name.trim()) e.push('Name is required.');
  if (!isCents(a.balance_snapshot)) e.push('Balance must be a dollar amount.');
  if (isDebtKind(a.kind) && a.balance_snapshot < 0) e.push('Enter debts as the positive amount owed.');
  if (!isISODate(a.snapshot_date)) e.push('Balance date must be a valid date.');
  if (isDebtKind(a.kind) && a.apr === undefined) e.push('APR is required for debts (enter 0 if none).');
  if ((a.promo_apr === undefined) !== (a.promo_end_date === undefined)) e.push('Promo APR needs both a rate and an end date.');
  for (const d of [a.statement_day, a.due_day]) if (d !== undefined && (!Number.isInteger(d) || d < 1 || d > 28)) e.push('Statement/due day must be 1–28.');
  if (a.term_months !== undefined && (!Number.isInteger(a.term_months) || a.term_months <= 0)) e.push('Term must be a whole number of months.');
  if (a.min_rule?.type === 'fixed' && a.min_rule.amount <= 0) e.push('Fixed minimum must be more than $0.');
  return e;
}
