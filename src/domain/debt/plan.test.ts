import { describe, expect, it } from 'vitest';
import type { Account } from '../types';
import { compareStrategies, firstMonthMinimums, payoffPlan } from './plan';
import { debt, rng } from './testUtils';

const asOf = '2026-01-01';

/** Fixed-minimum loans keep the rollover arithmetic exact. */
function loans(): Account[] {
  return [
    debt({ id: 'small', kind: 'personal_loan', balance_snapshot: 100_000, apr: 0.10, scheduled_payment: 10_000 }),
    debt({ id: 'mid', kind: 'auto_loan', balance_snapshot: 800_000, apr: 0.07, scheduled_payment: 20_000 }),
    debt({ id: 'big', kind: 'student_loan', balance_snapshot: 1_500_000, apr: 0.05, scheduled_payment: 15_000 }),
  ];
}

describe('payoffPlan', () => {
  it('budget below the sum of minimums → "budget short by $X"', () => {
    const r = payoffPlan(loans(), 40_000, 'avalanche', { asOf });
    expect(r).toEqual({ ok: false, reason: 'budget_short', shortBy: 5_000, month: 1 });
  });

  it('rollover: after debt #1 is paid, payment to #2 = its min + leftover + #1’s freed min (PLAN 3.3)', () => {
    const budget = 60_000; // mins 45,000 → leftover 15,000
    const r = payoffPlan(loans(), budget, 'snowball', { asOf });
    if (!r.ok) throw new Error('expected ok');
    const first = r.perDebt.find((d) => d.id === 'small')!;
    const k = first.payoffMonth; // index into timeline is k-1
    const next = r.timeline[k]!; // the month after
    expect(next.balances.small).toBe(0);
    expect(next.payments.small).toBe(0);
    expect(next.payments.mid).toBe(20_000 + 15_000 + 10_000);
    expect(next.payments.big).toBe(15_000);
    // before payoff the target gets min + leftover
    expect(r.timeline[0]!.payments.small).toBe(10_000 + 15_000);
    expect(r.timeline[0]!.payments.mid).toBe(20_000);
  });

  it('every month spends exactly the budget until the final month', () => {
    const r = payoffPlan(loans(), 60_000, 'avalanche', { asOf });
    if (!r.ok) throw new Error('expected ok');
    for (const m of r.timeline.slice(0, -1)) expect(m.totalPayment).toBe(60_000);
    expect(r.timeline.at(-1)!.totalBalance).toBe(0);
    expect(r.debtFreeDate).toBe(r.timeline.at(-1)!.date);
    const paid = r.timeline.reduce((s, m) => s + m.totalPayment, 0);
    expect(paid).toBe(2_400_000 + r.totalInterest);
  });

  it('avalanche targets highest APR first; snowball smallest balance first', () => {
    const ds = [
      debt({ id: 'lowBal', kind: 'credit_card', balance_snapshot: 50_000, apr: 0.12 }),
      debt({ id: 'hiApr', kind: 'credit_card', balance_snapshot: 400_000, apr: 0.29 }),
    ];
    const av = payoffPlan(ds, 50_000, 'avalanche', { asOf });
    const sb = payoffPlan(ds, 50_000, 'snowball', { asOf });
    if (!av.ok || !sb.ok) throw new Error('expected ok');
    expect(av.timeline[0]!.target).toBe('hiApr');
    expect(sb.timeline[0]!.target).toBe('lowBal');
    expect(av.totalInterest).toBeLessThan(sb.totalInterest);
  });

  it('tie-breaks: avalanche equal APR → smaller balance; snowball equal balance → higher APR', () => {
    const a = [
      debt({ id: 'x', kind: 'credit_card', balance_snapshot: 300_000, apr: 0.2 }),
      debt({ id: 'y', kind: 'credit_card', balance_snapshot: 200_000, apr: 0.2 }),
    ];
    const av = payoffPlan(a, 50_000, 'avalanche', { asOf });
    if (!av.ok) throw new Error();
    expect(av.timeline[0]!.target).toBe('y');
    const b = [
      debt({ id: 'p', kind: 'credit_card', balance_snapshot: 200_000, apr: 0.1 }),
      debt({ id: 'q', kind: 'credit_card', balance_snapshot: 200_000, apr: 0.2 }),
    ];
    const sb = payoffPlan(b, 50_000, 'snowball', { asOf });
    if (!sb.ok) throw new Error();
    expect(sb.timeline[0]!.target).toBe('q');
  });

  it('avalanche uses the APR in effect: a 0% promo card is not the target', () => {
    const ds = [
      debt({ id: 'promo', kind: 'credit_card', balance_snapshot: 300_000, apr: 0.3, promo_apr: 0, promo_end_date: '2026-12-31' }),
      debt({ id: 'reg', kind: 'credit_card', balance_snapshot: 300_000, apr: 0.18 }),
    ];
    const r = payoffPlan(ds, 60_000, 'avalanche', { asOf });
    if (!r.ok) throw new Error();
    expect(r.timeline[0]!.target).toBe('reg');
  });

  it('custom order: customOrder ids, else custom_priority', () => {
    const ds = loans();
    const r1 = payoffPlan(ds, 60_000, 'custom', { asOf, customOrder: ['big', 'small', 'mid'] });
    if (!r1.ok) throw new Error();
    expect(r1.timeline[0]!.target).toBe('big');
    ds[1]!.custom_priority = 1;
    ds[0]!.custom_priority = 2;
    ds[2]!.custom_priority = 3;
    const r2 = payoffPlan(ds, 60_000, 'custom', { asOf });
    if (!r2.ok) throw new Error();
    expect(r2.timeline[0]!.target).toBe('mid');
  });

  it('mortgage is excluded unless toggled in; deleted and zero-balance debts ignored', () => {
    const ds = [
      ...loans(),
      debt({ id: 'home', kind: 'mortgage', balance_snapshot: 20_000_000, apr: 0.065, scheduled_payment: 126_414 }),
      debt({ id: 'gone', kind: 'credit_card', balance_snapshot: 90_000, apr: 0.2, deleted_at: '2026-01-02T00:00:00Z' }),
      debt({ id: 'zero', kind: 'credit_card', balance_snapshot: 0, apr: 0.2 }),
      debt({ id: 'chk', kind: 'checking', balance_snapshot: 500_000 }),
    ];
    const r = payoffPlan(ds, 60_000, 'avalanche', { asOf });
    if (!r.ok) throw new Error();
    expect(r.perDebt.map((d) => d.id).sort()).toEqual(['big', 'mid', 'small']);
    const withHome = payoffPlan(ds, 300_000, 'avalanche', { asOf, includeMortgage: true });
    if (!withHome.ok) throw new Error();
    expect(withHome.perDebt.map((d) => d.id)).toContain('home');
  });

  it('a budget that only covers flat minimums on a negatively amortizing card → never pays off', () => {
    const ds = [debt({ kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, min_rule: { type: 'fixed', amount: 9_000 } })];
    const r = payoffPlan(ds, 9_000, 'avalanche', { asOf });
    expect(r).toMatchObject({ ok: false, reason: 'never_pays_off' });
  });

  it('firstMonthMinimums sums this month’s minimums', () => {
    expect(firstMonthMinimums(loans(), { asOf })).toBe(45_000);
  });

  it('no debts → debt-free now', () => {
    const r = payoffPlan([], 10_000, 'avalanche', { asOf });
    expect(r).toMatchObject({ ok: true, months: 0, totalInterest: 0, debtFreeDate: asOf });
  });
});

describe('compareStrategies', () => {
  it('returns all three, interest saved vs snowball, and first-debt-cleared months', () => {
    const ds = [
      debt({ id: 'a', kind: 'credit_card', balance_snapshot: 80_000, apr: 0.15, min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 2_500 } }),
      debt({ id: 'b', kind: 'credit_card', balance_snapshot: 600_000, apr: 0.2799, min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 3_500 } }),
      debt({ id: 'c', kind: 'auto_loan', balance_snapshot: 1_200_000, apr: 0.069, scheduled_payment: 35_000 }),
    ];
    const c = compareStrategies(ds, 120_000, { asOf });
    if (!c.avalanche.ok || !c.snowball.ok || !c.minimumsOnly.ok) throw new Error('expected ok');
    expect(c.interestSavedVsSnowball).toBe(c.snowball.totalInterest - c.avalanche.totalInterest);
    expect(c.interestSavedVsSnowball!).toBeGreaterThan(0);
    expect(c.minimumsOnly.totalInterest).toBeGreaterThan(c.snowball.totalInterest);
    expect(c.firstDebtClearedMonths.snowball!).toBeLessThan(c.firstDebtClearedMonths.avalanche!);
  });

  it('property: avalanche total interest ≤ snowball for 100 random debt sets (PLAN 3.3)', () => {
    const rand = rng(20261128);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    let checked = 0;
    for (let t = 0; t < 100; t++) {
      const n = int(2, 6);
      const ds: Account[] = [];
      for (let i = 0; i < n; i++) {
        const balance = int(10_000, 2_500_000);
        const apr = int(0, 3_000) / 10_000;
        if (rand() < 0.6) {
          ds.push(debt({ kind: 'credit_card', balance_snapshot: balance, apr,
            min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: int(2_500, 4_000) } }));
        } else {
          const term = int(12, 120);
          ds.push(debt({ kind: 'personal_loan', balance_snapshot: balance, apr, scheduled_payment: Math.ceil(balance / term) + Math.ceil((balance * apr) / 12) }));
        }
      }
      const c = compareStrategies(ds, firstMonthMinimums(ds, { asOf }) + int(0, 100_000), { asOf });
      if (!c.avalanche.ok || !c.snowball.ok) throw new Error(`case ${t} failed to pay off`);
      expect(c.avalanche.totalInterest, `case ${t}`).toBeLessThanOrEqual(c.snowball.totalInterest);
      checked++;
    }
    expect(checked).toBe(100);
  });
});
