// Statement periods — PLAN.md 4: monthly (calendar), annual (calendar year), bi-weekly (14-day windows from an anchor).
import { addDays, addMonths, daysBetween, daysInMonth, makeISODate, parseISODate } from '../lib/date';
import type { ISODate, StatementPeriod } from './types';

/** Inclusive date range. */
export interface DateRange { start: ISODate; end: ISODate }

/** The period of `kind` that contains `date`. Bi-weekly needs `anchor` (any start date of a window). */
export function periodContaining(kind: StatementPeriod, date: ISODate, anchor?: ISODate): DateRange {
  const { y, m } = parseISODate(date);
  if (kind === 'monthly') return { start: makeISODate(y, m, 1), end: makeISODate(y, m, daysInMonth(y, m)) };
  if (kind === 'annual') return { start: makeISODate(y, 1, 1), end: makeISODate(y, 12, 31) };
  const a = anchor ?? date;
  const k = Math.floor(daysBetween(a, date) / 14);
  const start = addDays(a, 14 * k);
  return { start, end: addDays(start, 13) };
}

/** The period `n` steps after (or before, if negative) `r`. */
export function shiftPeriod(kind: StatementPeriod, r: DateRange, n: number, anchor?: ISODate): DateRange {
  if (kind === 'biweekly') return periodContaining(kind, addDays(r.start, 14 * n), anchor ?? r.start);
  return periodContaining(kind, addMonths(r.start, kind === 'monthly' ? n : 12 * n));
}

export const inRange = (d: ISODate, r: DateRange) => d >= r.start && d <= r.end;
