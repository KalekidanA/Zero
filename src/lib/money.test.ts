import { describe, expect, it } from 'vitest';
import { dollarsToCents, formatCents, isCents, parseDollars, roundHalfEven } from './money';

describe('roundHalfEven', () => {
  it('rounds ties to even', () => {
    expect(roundHalfEven(0.5)).toBe(0);
    expect(roundHalfEven(1.5)).toBe(2);
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(3.5)).toBe(4);
    expect(roundHalfEven(-0.5)).toBe(0);
    expect(roundHalfEven(-1.5)).toBe(-2);
    expect(roundHalfEven(-2.5)).toBe(-2);
  });
  it('rounds non-ties normally', () => {
    expect(roundHalfEven(2.4)).toBe(2);
    expect(roundHalfEven(2.6)).toBe(3);
    expect(roundHalfEven(-2.6)).toBe(-3);
    expect(roundHalfEven(-2.4)).toBe(-2);
    expect(roundHalfEven(7)).toBe(7);
  });
  it('absorbs float noise around ties', () => {
    expect(roundHalfEven(2.5000000000001)).toBe(2);
    expect(roundHalfEven(3.4999999999999)).toBe(4);
    // 100000 * 0.2499 / 12 = 2082.5 in exact math
    expect(roundHalfEven((100000 * 0.2499) / 12)).toBe(2082);
  });
  it('never returns -0', () => {
    expect(Object.is(roundHalfEven(-0.4), 0)).toBe(true);
  });
  it('rejects non-finite', () => {
    expect(() => roundHalfEven(NaN)).toThrow();
    expect(() => roundHalfEven(Infinity)).toThrow();
  });
});

describe('dollarsToCents / isCents', () => {
  it('converts', () => {
    expect(dollarsToCents(12.34)).toBe(1234);
    expect(dollarsToCents(0.1 + 0.2)).toBe(30);
    expect(dollarsToCents(1.005)).toBe(100); // 100.49999… → 100 (1.005 is not exact in binary)
  });
  it('validates integers', () => {
    expect(isCents(100)).toBe(true);
    expect(isCents(1.5)).toBe(false);
    expect(isCents('1')).toBe(false);
  });
});

describe('parseDollars', () => {
  it('parses common formats', () => {
    expect(parseDollars('1,234.56')).toBe(123456);
    expect(parseDollars('$12')).toBe(1200);
    expect(parseDollars('.5')).toBe(50);
    expect(parseDollars('7.')).toBe(700);
    expect(parseDollars('-0.05')).toBe(-5);
    expect(parseDollars('(40.00)')).toBe(-4000);
    expect(parseDollars(' +3.10 ')).toBe(310);
    expect(parseDollars('-0')).toBe(0);
  });
  it('rounds extra digits half-even exactly', () => {
    expect(parseDollars('1.005')).toBe(100);
    expect(parseDollars('1.015')).toBe(102);
    expect(parseDollars('1.0051')).toBe(101);
    expect(parseDollars('1.009')).toBe(101);
    expect(parseDollars('0.995')).toBe(100);
  });
  it('rejects garbage', () => {
    expect(parseDollars('')).toBeNull();
    expect(parseDollars('.')).toBeNull();
    expect(parseDollars('abc')).toBeNull();
    expect(parseDollars('1.2.3')).toBeNull();
    expect(parseDollars('1e5')).toBeNull();
  });
});

describe('formatCents', () => {
  it('formats USD', () => {
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(5)).toBe('$0.05');
    expect(formatCents(-500)).toBe('-$5.00');
    expect(formatCents(0)).toBe('$0.00');
  });
  it('rejects fractional cents', () => {
    expect(() => formatCents(1.5)).toThrow();
  });
});
