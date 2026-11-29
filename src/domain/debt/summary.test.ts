import { describe, expect, it } from 'vitest';
import { debtSummary } from './summary';
import { debt } from './testUtils';

const asOf = '2026-04-01'; // 30-day month

describe('debtSummary', () => {
  const card = debt({
    id: 'card', kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, credit_limit: 1_000_000,
    min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 3_500 }, planned_payment: 30_000,
  });
  const promo = debt({
    id: 'promo', kind: 'credit_card', balance_snapshot: 300_000, apr: 0.2499, promo_apr: 0, promo_end_date: '2026-09-30',
    min_rule: { type: 'fixed', amount: 10_000 },
  });
  const auto = debt({ id: 'auto', kind: 'auto_loan', balance_snapshot: 1_000_000, apr: 0.06, original_principal: 1_000_000, term_months: 36 });
  const bad = debt({ id: 'bad', kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, min_rule: { type: 'fixed', amount: 9_000 } });
  const chk = debt({ id: 'chk', kind: 'checking', balance_snapshot: 900_000 });
  const s = debtSummary([card, promo, auto, chk], asOf);
  const by = (id: string) => s.debts.find((d) => d.id === id)!;

  it('only debt accounts with a balance; sorted by interest cost (desc)', () => {
    expect(s.debts.map((d) => d.id)).toEqual(['card', 'auto', 'promo']);
  });

  it('card row: interest, minimum, principal portion, utilization, payoffs, interest saved', () => {
    const c = by('card');
    expect(c.balance).toBe(500_000);
    expect(c.apr).toBe(0.24);
    expect(c.interestThisMonth).toBe(9_863);
    expect(c.minPayment).toBe(5_000 + 9_863);
    expect(c.principalPortionOfMin).toBe(5_000);
    expect(c.utilization).toBe(0.5);
    expect(c.atMinimum.neverPaysOff).toBe(false);
    expect(c.atPlanned).not.toBeNull();
    expect(c.interestSaved).toBe(c.atMinimum.totalInterest - c.atPlanned!.totalInterest);
    expect(c.interestSaved!).toBeGreaterThan(0);
  });

  it('promo row reports promo APR and end date; loan uses computed P&I as minimum', () => {
    expect(by('promo')).toMatchObject({ apr: 0, promoUntil: '2026-09-30', interestThisMonth: 0 });
    const a = by('auto');
    expect(a.minPayment).toBe(30_422);
    expect(a.interestThisMonth).toBe(5_000);
    expect(a.utilization).toBeNull();
    expect(a.atMinimum.months).toBe(36);
    expect(a.atPlanned).toBeNull();
  });

  it('totals', () => {
    expect(s.totals.totalDebt).toBe(1_800_000);
    expect(s.totals.totalMonthlyInterest).toBe(9_863 + 5_000);
    expect(s.totals.totalDailyInterest).toBe(Math.round((9_863 + 5_000) / 30));
    expect(s.totals.totalMinimums).toBe(14_863 + 10_000 + 30_422);
    // balance-weighted APR in effect: (5000×.24 + 3000×0 + 10000×.06)/18000
    expect(s.totals.weightedAvgApr).toBeCloseTo((5_000 * 0.24 + 10_000 * 0.06) / 18_000, 10);
    expect(s.totals.totalRemainingInterest).toBe(
      by('card').atPlanned!.totalInterest + by('promo').atMinimum.totalInterest + by('auto').atMinimum.totalInterest,
    );
    expect(s.totals.anyNeverPaysOff).toBe(false);
  });

  it('flags negative amortization and nulls total remaining interest', () => {
    const s2 = debtSummary([bad], asOf);
    expect(s2.debts[0]!.atMinimum.neverPaysOff).toBe(true);
    expect(s2.debts[0]!.principalPortionOfMin).toBeLessThan(0);
    expect(s2.totals.anyNeverPaysOff).toBe(true);
    expect(s2.totals.totalRemainingInterest).toBeNull();
  });

  it('empty → zeros', () => {
    expect(debtSummary([], asOf).totals).toMatchObject({ totalDebt: 0, totalMonthlyInterest: 0, weightedAvgApr: 0 });
  });
});
