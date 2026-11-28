import { parseISODate, type ISODate } from '../lib/date';
import { formatCents } from '../lib/money';

export const money = formatCents;
export const moneyOrDash = (c: number | null | undefined) => (c === null || c === undefined ? '—' : formatCents(c));

const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** '2029-03-01' → 'Mar 2029' (built from parts, never new Date(str)). */
export function monthLabel(d: ISODate | null | undefined): string {
  if (!d) return '—';
  const { y, m } = parseISODate(d);
  return monthFmt.format(new Date(y, m - 1, 1));
}
export function dayLabel(d: ISODate | null | undefined): string {
  if (!d) return '—';
  const { y, m, d: dd } = parseISODate(d);
  return dayFmt.format(new Date(y, m - 1, dd));
}
export const centsToInput = (c: number | undefined) => (c === undefined ? '' : (c / 100).toFixed(2));
export const pct = (x: number) => `${Math.round(x * 100)}%`;
