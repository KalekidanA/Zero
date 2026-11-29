// Next due date + account sorting for the Money tab — UPDATE_01 A3.
import { addMonths, makeISODate, parseISODate } from '../lib/date';
import { isDebtKind } from './accounts';
import { monthlyInterest } from './debt/rates';
import type { Account, Cents, DayOfMonth, ISODate, SortKey } from './types';

/** This month's due day if it is on/after today, else next month's. null when there is no due day. */
export function nextDueDate(dueDay: DayOfMonth | null | undefined, today: ISODate): ISODate | null {
  if (dueDay === null || dueDay === undefined) return null;
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw new RangeError(`due day must be 1–28: ${dueDay}`);
  const { y, m, d } = parseISODate(today);
  const thisMonth = makeISODate(y, m, dueDay);
  return dueDay >= d ? thisMonth : addMonths(thisMonth, 1);
}

/** Next due date for a debt account (null for non-debts or no due day). */
export function accountNextDue(a: Account, today: ISODate): ISODate | null {
  return isDebtKind(a.kind) ? nextDueDate(a.due_day, today) : null;
}

/** This month's interest on a debt (null for non-debts). */
function interestOf(a: Account, today: ISODate): Cents | null {
  return isDebtKind(a.kind) ? monthlyInterest(a, a.balance_snapshot, today) : null;
}

/** Nulls sort last; otherwise `cmp`. */
function nullsLast<T>(x: T | null, y: T | null, cmp: (a: T, b: T) => number): number {
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return cmp(x, y);
}

const desc = (a: number, b: number) => b - a;

/**
 * Stable sort. Pass accounts already re-based to current balances.
 * due_soonest: soonest next due first; accounts without a due date go last, by balance high → low.
 */
export function sortAccounts(accounts: readonly Account[], key: SortKey, today: ISODate): Account[] {
  const list = [...accounts];
  switch (key) {
    case 'due_soonest': {
      const due = new Map(list.map((a) => [a.id, accountNextDue(a, today)]));
      return list.sort((a, b) => nullsLast(due.get(a.id)!, due.get(b.id)!, (x, y) => (x < y ? -1 : x > y ? 1 : 0))
        || (due.get(a.id) === null && due.get(b.id) === null ? b.balance_snapshot - a.balance_snapshot : 0));
    }
    case 'balance_desc': return list.sort((a, b) => b.balance_snapshot - a.balance_snapshot);
    case 'balance_asc': return list.sort((a, b) => a.balance_snapshot - b.balance_snapshot);
    case 'apr_desc': return list.sort((a, b) => nullsLast(a.apr ?? null, b.apr ?? null, desc));
    case 'interest_desc': {
      const i = new Map(list.map((a) => [a.id, interestOf(a, today)]));
      return list.sort((a, b) => nullsLast(i.get(a.id)!, i.get(b.id)!, desc));
    }
    case 'name_asc': return list.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }
}

