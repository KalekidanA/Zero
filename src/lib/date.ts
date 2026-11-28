/** Date-only strings 'YYYY-MM-DD'. Never pass these to `new Date(str)` (parses as UTC → off-by-one). */
export type ISODate = string;

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** month is 1–12. */
export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`bad month: ${month}`);
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

export function parseISODate(d: ISODate): { y: number; m: number; d: number } {
  const m = RE.exec(d);
  if (!m) throw new RangeError(`not a YYYY-MM-DD date: ${d}`);
  const y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
  if (mo < 1 || mo > 12 || day < 1 || day > daysInMonth(y, mo)) throw new RangeError(`invalid date: ${d}`);
  return { y, m: mo, d: day };
}

export function isISODate(d: unknown): d is ISODate {
  if (typeof d !== 'string') return false;
  try { parseISODate(d); return true; } catch { return false; }
}

export function makeISODate(y: number, m: number, d: number): ISODate {
  const s = `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
  parseISODate(s); // validate
  return s;
}

/** Add months, clamping to month end: 2026-01-31 + 1 → 2026-02-28. n may be negative. */
export function addMonths(date: ISODate, n: number): ISODate {
  if (!Number.isInteger(n)) throw new RangeError(`addMonths: n must be an integer: ${n}`);
  const { y, m, d } = parseISODate(date);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = idx - ny * 12 + 1;
  return makeISODate(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** Add days (may be negative). Uses UTC arithmetic internally, so DST never shifts the result. */
export function addDays(date: ISODate, n: number): ISODate {
  if (!Number.isInteger(n)) throw new RangeError(`addDays: n must be an integer: ${n}`);
  const { y, m, d } = parseISODate(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return makeISODate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const pa = parseISODate(a), pb = parseISODate(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86_400_000);
}

/** -1, 0, 1. Valid ISO dates compare correctly as strings; validated first. */
export function compareDates(a: ISODate, b: ISODate): -1 | 0 | 1 {
  parseISODate(a); parseISODate(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Today in the device's LOCAL time zone (not UTC). */
export function today(now: Date = new Date()): ISODate {
  return makeISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
