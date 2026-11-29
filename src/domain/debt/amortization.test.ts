import { describe, expect, it } from 'vitest';
import { amortizedPayment, amortizationSchedule } from './amortization';

const mortgage = { principal: 20_000_000, apr: 0.065, termMonths: 360, firstPaymentDate: '2026-02-01' };

describe('amortizedPayment (PLAN 3.3)', () => {
  it('$10,000 at 6% for 36 months = $304.22', () => {
    expect(amortizedPayment(1_000_000, 0.06, 36)).toBe(30_422);
  });
  it('$200,000 at 6.5% for 360 months = $1,264.14', () => {
    expect(amortizedPayment(20_000_000, 0.065, 360)).toBe(126_414);
  });
  it('$12,000 at 0% for 24 months = $500.00', () => {
    expect(amortizedPayment(1_200_000, 0, 24)).toBe(50_000);
  });
  it('returns integer cents and rejects bad input', () => {
    expect(Number.isInteger(amortizedPayment(1_234_567, 0.0799, 61))).toBe(true);
    expect(amortizedPayment(0, 0.05, 12)).toBe(0);
    expect(() => amortizedPayment(100_000, 0.05, 0)).toThrow();
    expect(() => amortizedPayment(100.5, 0.05, 12)).toThrow();
    expect(() => amortizedPayment(100_000, -0.01, 12)).toThrow();
  });
});

describe('amortizationSchedule', () => {
  const base = amortizationSchedule(mortgage);
  const last = base[base.length - 1]!;

  it('$200k mortgage: total interest ≈ $255,089 (±$5)', () => {
    expect(Math.abs(last.cumulativeInterest - 25_508_900)).toBeLessThanOrEqual(500);
  });

  it('pays off in exactly 360 rows, balance hits 0, final payment capped', () => {
    expect(base).toHaveLength(360);
    expect(last.balanceAfter).toBe(0);
    expect(last.payment).toBeLessThanOrEqual(126_414 + 100);
    expect(base[0]!.payment).toBe(126_414);
  });

  it('rows are internally consistent (cents, principal + interest = payment)', () => {
    let bal = mortgage.principal;
    let cum = 0;
    for (const r of base) {
      expect(Number.isInteger(r.interest) && Number.isInteger(r.principal)).toBe(true);
      expect(r.interest + r.principal + r.extra).toBe(r.payment);
      bal -= r.principal + r.extra;
      cum += r.interest;
      expect(r.balanceAfter).toBe(bal);
      expect(r.cumulativeInterest).toBe(cum);
    }
  });

  it('first row: interest = round(200000 × 0.065/12) = $1,083.33', () => {
    expect(base[0]!.interest).toBe(108_333);
    expect(base[0]!.date).toBe('2026-02-01');
    expect(base[1]!.date).toBe('2026-03-01');
  });

  it('extra $100/mo principal → earlier payoff AND lower interest (PLAN 3.3)', () => {
    const extra = amortizationSchedule(mortgage, { extraPrincipalMonthly: 10_000 });
    const xl = extra[extra.length - 1]!;
    expect(extra.length).toBeLessThan(base.length);
    expect(xl.cumulativeInterest).toBeLessThan(last.cumulativeInterest);
    expect(xl.balanceAfter).toBe(0);
    expect(extra[0]!.extra).toBe(10_000);
  });

  it('lump sum is applied in the row on/after its date', () => {
    const s = amortizationSchedule(
      { principal: 1_000_000, apr: 0.06, termMonths: 36, firstPaymentDate: '2026-01-15' },
      { lumpSums: [{ date: '2026-03-01', amount: 200_000 }] },
    );
    expect(s[0]!.extra).toBe(0);
    expect(s[1]!.extra).toBe(0);
    expect(s[2]!.extra).toBe(200_000); // row dated 2026-03-15
    expect(s.length).toBeLessThan(36);
  });

  it('a huge lump sum pays the loan off immediately and never overpays', () => {
    const s = amortizationSchedule(
      { principal: 1_000_000, apr: 0.06, termMonths: 36, firstPaymentDate: '2026-01-15' },
      { lumpSums: [{ date: '2026-01-01', amount: 5_000_000 }] },
    );
    expect(s).toHaveLength(1);
    expect(s[0]!.balanceAfter).toBe(0);
    expect(s[0]!.principal + s[0]!.extra).toBe(1_000_000);
  });

  it('0% loan: 24 payments of $500, no interest', () => {
    const s = amortizationSchedule({ principal: 1_200_000, apr: 0, termMonths: 24, firstPaymentDate: '2026-01-31' });
    expect(s).toHaveLength(24);
    expect(s.every((r) => r.interest === 0 && r.payment === 50_000)).toBe(true);
    expect(s[1]!.date).toBe('2026-02-28'); // month-end clamp, no drift
    expect(s[2]!.date).toBe('2026-03-31');
  });
});
