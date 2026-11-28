import { describe, expect, it } from 'vitest';
import {
  addDays, addMonths, compareDates, daysBetween, daysInMonth, isISODate, isLeapYear, parseISODate, today,
} from './date';

describe('daysInMonth', () => {
  it('handles month lengths and leap years', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(isLeapYear(2024)).toBe(true);
  });
  it('rejects bad months', () => {
    expect(() => daysInMonth(2026, 0)).toThrow();
    expect(() => daysInMonth(2026, 13)).toThrow();
  });
});

describe('parse / validate', () => {
  it('parses without time-zone shift', () => {
    expect(parseISODate('2026-01-05')).toEqual({ y: 2026, m: 1, d: 5 });
  });
  it('validates', () => {
    expect(isISODate('2026-02-28')).toBe(true);
    expect(isISODate('2026-02-29')).toBe(false);
    expect(isISODate('2026-13-01')).toBe(false);
    expect(isISODate('2026-1-5')).toBe(false);
    expect(isISODate('2026-01-05T00:00')).toBe(false);
    expect(isISODate(20260105)).toBe(false);
  });
});

describe('addMonths', () => {
  it('adds simple months', () => {
    expect(addMonths('2026-01-15', 1)).toBe('2026-02-15');
    expect(addMonths('2026-11-15', 2)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', 0)).toBe('2026-01-15');
  });
  it('clamps to month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
  });
  it('handles negatives and long spans', () => {
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-01', 360)).toBe('2056-01-01');
    expect(addMonths('2026-01-01', -25)).toBe('2023-12-01');
  });
  it('rejects non-integer n', () => {
    expect(() => addMonths('2026-01-01', 1.5)).toThrow();
  });
});

describe('addDays / daysBetween', () => {
  it('crosses month, year and DST boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09'); // US DST start
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-01-01', 14)).toBe('2026-01-15');
  });
  it('counts days', () => {
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364);
    expect(daysBetween('2026-03-01', '2026-02-01')).toBe(-28);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
  });
});

describe('compareDates', () => {
  it('orders dates', () => {
    expect(compareDates('2026-01-05', '2026-01-06')).toBe(-1);
    expect(compareDates('2026-01-06', '2026-01-05')).toBe(1);
    expect(compareDates('2026-01-05', '2026-01-05')).toBe(0);
    expect(['2026-10-01', '2025-12-31', '2026-02-01'].sort(compareDates)).toEqual(['2025-12-31', '2026-02-01', '2026-10-01']);
  });
  it('rejects invalid input', () => {
    expect(() => compareDates('2026-1-5', '2026-01-05')).toThrow();
  });
});

describe('today', () => {
  it('uses local calendar fields, not UTC', () => {
    // Local 11:30pm on Jan 4 — in Eastern time this is already Jan 5 in UTC.
    expect(today(new Date(2026, 0, 4, 23, 30))).toBe('2026-01-04');
    expect(today(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });
  it('returns a valid date by default', () => {
    expect(isISODate(today())).toBe(true);
  });
});
