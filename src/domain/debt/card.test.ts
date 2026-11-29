import { describe, expect, it } from 'vitest';
import { aprInEffect, cardMinimumPayment, cardMonthlyInterest } from './rates';
import { cardProjection } from './projection';
import { debt } from './testUtils';

const card5k = (extra = {}) => debt({ kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, ...extra });

describe('cardMonthlyInterest', () => {
  it('daily periodic rate × days in month (31-day Jan)', () => {
    // 5000 × 0.24/365 × 31 = 101.917… → $101.92
    expect(cardMonthlyInterest(card5k(), '2026-01-10')).toBe(10_192);
  });
  it('30-day month and 28-day Feb', () => {
    expect(cardMonthlyInterest(card5k(), '2026-04-01')).toBe(9_863); // 98.630
    expect(cardMonthlyInterest(card5k(), '2026-02-01')).toBe(9_205); // 92.055
  });
  it('monthly-rate mode = APR/12', () => {
    expect(cardMonthlyInterest(card5k(), '2026-01-10', { rateMode: 'monthly' })).toBe(10_000);
  });
  it('pays in full → $0 (grace period)', () => {
    expect(cardMonthlyInterest(card5k(), '2026-01-10', { paysInFull: true })).toBe(0);
  });
  it('balance override and zero balance', () => {
    expect(cardMonthlyInterest(card5k(), '2026-01-10', { balance: 0 })).toBe(0);
    expect(cardMonthlyInterest(card5k(), '2026-01-10', { balance: 100_000, rateMode: 'monthly' })).toBe(2_000);
  });
});

describe('promo APR', () => {
  const promo = debt({
    kind: 'credit_card', balance_snapshot: 300_000, apr: 0.2499, promo_apr: 0, promo_end_date: '2026-06-30',
    min_rule: { type: 'fixed', amount: 10_000 },
  });
  it('aprInEffect: promo through the end month, regular APR the month after', () => {
    expect(aprInEffect(promo, '2026-01-01')).toBe(0);
    expect(aprInEffect(promo, '2026-06-30')).toBe(0);
    expect(aprInEffect(promo, '2026-07-01')).toBe(0.2499);
  });
  it('$3,000 at 0% until month 6, then 24.99% → $0 interest months 1–6, nonzero month 7 (PLAN 3.3)', () => {
    const p = cardProjection(promo, 'minimum', { asOf: '2026-01-01' });
    for (let i = 0; i < 6; i++) expect(p.schedule[i]!.interest).toBe(0);
    expect(p.schedule[6]!.interest).toBeGreaterThan(0);
    // month 7 = July: (3000 − 600) × 0.2499/365 × 31 = 50.94
    expect(p.schedule[6]!.interest).toBe(5_094);
  });
});

describe('cardMinimumPayment', () => {
  const rule = { type: 'percent_plus_interest' as const, percent: 0.01, floor: 3_500 };
  it('1% + interest with $35 floor on a $500 balance → $35 floor applies (PLAN 3.3)', () => {
    const c = debt({ kind: 'credit_card', balance_snapshot: 50_000, apr: 0.24, min_rule: rule });
    const interest = cardMonthlyInterest(c, '2026-01-01');
    expect(cardMinimumPayment(c, 50_000, interest)).toBe(3_500);
  });
  it('1% + interest above the floor', () => {
    const c = debt({ kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, min_rule: rule });
    expect(cardMinimumPayment(c, 500_000, 10_192)).toBe(5_000 + 10_192);
  });
  it('percent rule and fixed rule', () => {
    const p = debt({ kind: 'credit_card', balance_snapshot: 0, min_rule: { type: 'percent', percent: 0.03, floor: 2_500 } });
    expect(cardMinimumPayment(p, 500_000, 9_000)).toBe(15_000);
    expect(cardMinimumPayment(p, 50_000, 900)).toBe(2_500);
    const f = debt({ kind: 'credit_card', balance_snapshot: 0, min_rule: { type: 'fixed', amount: 7_500 } });
    expect(cardMinimumPayment(f, 500_000, 9_000)).toBe(7_500);
  });
  it('never more than balance + interest', () => {
    const c = debt({ kind: 'credit_card', balance_snapshot: 1_000, min_rule: rule });
    expect(cardMinimumPayment(c, 1_000, 20)).toBe(1_020);
    expect(cardMinimumPayment(c, 0, 0)).toBe(0);
  });
  it('default rule when missing: 1% + interest, $25 floor', () => {
    const c = debt({ kind: 'credit_card', balance_snapshot: 0 });
    expect(cardMinimumPayment(c, 100_000, 2_000)).toBe(3_000);
    expect(cardMinimumPayment(c, 10_000, 200)).toBe(2_500);
  });
});

describe('cardProjection', () => {
  it('$5,000 at 24%, fixed $200, monthly-rate mode → 35 full payments + $0.57 stub (n = ln2/ln1.02 ≈ 35.003) (PLAN 3.3)', () => {
    const p = cardProjection(card5k(), { fixed: 20_000 }, { asOf: '2026-01-01', rateMode: 'monthly' });
    expect(Math.log(2) / Math.log(1.02)).toBeCloseTo(35.003, 3);
    expect(p.neverPaysOff).toBe(false);
    expect(p.schedule.filter((r) => r.payment === 20_000)).toHaveLength(35);
    expect(p.schedule[35]!.payment).toBe(57);
    expect(p.months).toBe(36);
    expect(p.payoffDate).toBe('2028-12-01');
    expect(p.totalPaid).toBe(35 * 20_000 + 57);
    expect(p.totalPaid - p.totalInterest).toBe(500_000);
  });

  it('$5,000 at 24%, fixed $100 → neverPaysOff (both rate modes) (PLAN 3.3)', () => {
    for (const rateMode of ['monthly', 'daily'] as const) {
      const p = cardProjection(card5k(), { fixed: 10_000 }, { asOf: '2026-01-01', rateMode });
      expect(p.neverPaysOff).toBe(true);
      expect(p.months).toBeNull();
      expect(p.payoffDate).toBeNull();
    }
  });

  it('payment barely above interest still pays off (not falsely flagged)', () => {
    const p = cardProjection(card5k(), { fixed: 10_500 }, { asOf: '2026-01-01', rateMode: 'monthly' });
    expect(p.neverPaysOff).toBe(false);
    expect(p.months).toBeGreaterThan(100);
  });

  it('percent-only minimum below the monthly rate → negative amortization flagged', () => {
    const c = card5k({ apr: 0.3, min_rule: { type: 'percent', percent: 0.02, floor: 2_500 } });
    expect(cardProjection(c, 'minimum', { asOf: '2026-01-01' }).neverPaysOff).toBe(true);
  });

  it('minimum (1% + interest) pays off; planned beats minimum on interest', () => {
    const c = card5k({ min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 3_500 }, planned_payment: 30_000 });
    const min = cardProjection(c, 'minimum', { asOf: '2026-01-01' });
    const plan = cardProjection(c, 'planned', { asOf: '2026-01-01' });
    expect(min.neverPaysOff).toBe(false);
    expect(plan.neverPaysOff).toBe(false);
    expect(plan.months!).toBeLessThan(min.months!);
    expect(plan.totalInterest).toBeLessThan(min.totalInterest);
    expect(min.schedule.at(-1)!.balanceAfter).toBe(0);
  });

  it('planned with no planned_payment falls back to the minimum', () => {
    const c = card5k();
    expect(cardProjection(c, 'planned', { asOf: '2026-01-01' }).totalInterest)
      .toBe(cardProjection(c, 'minimum', { asOf: '2026-01-01' }).totalInterest);
  });

  it('zero balance → paid off, 0 months', () => {
    const p = cardProjection(card5k({ balance_snapshot: 0 }), 'minimum', { asOf: '2026-01-01' });
    expect(p).toMatchObject({ months: 0, payoffDate: '2026-01-01', totalInterest: 0, neverPaysOff: false });
  });
});
