import { describe, expect, it } from 'vitest';
import { debtOrder } from './order';
import { payoffPlan } from './plan';
import { debt } from './testUtils';

const asOf = '2026-01-01';
const accts = () => [
  debt({ id: 'big-hi', kind: 'personal_loan', balance_snapshot: 900_000, apr: 0.18, scheduled_payment: 30_000 }),
  debt({ id: 'small-lo', kind: 'student_loan', balance_snapshot: 50_000, apr: 0.04, scheduled_payment: 10_000 }),
  debt({ id: 'mid', kind: 'auto_loan', balance_snapshot: 300_000, apr: 0.09, scheduled_payment: 15_000, planned_payment: 25_000 }),
  debt({ id: 'house', kind: 'mortgage', balance_snapshot: 20_000_000, apr: 0.065, scheduled_payment: 130_000 }),
  debt({ id: 'paid', kind: 'credit_card', balance_snapshot: 0, apr: 0.25 }),
];
const ids = (r: { id: string }[]) => r.map((x) => x.id);

describe('debtOrder', () => {
  it('avalanche / snowball / custom match payoffPlan ordering; mortgage included; $0 debts left out', () => {
    expect(ids(debtOrder(accts(), 'avalanche', { asOf }))).toEqual(['big-hi', 'mid', 'house', 'small-lo']);
    expect(ids(debtOrder(accts(), 'snowball', { asOf }))).toEqual(['small-lo', 'mid', 'big-hi', 'house']);
    expect(ids(debtOrder(accts(), 'custom', { asOf, customOrder: ['house', 'small-lo'] }))).toEqual(['house', 'small-lo', 'big-hi', 'mid']);
    for (const s of ['avalanche', 'snowball'] as const) {
      const plan = payoffPlan(accts(), 200_000, s, { asOf, includeMortgage: true });
      if (!plan.ok) throw new Error('plan');
      expect(debtOrder(accts(), s, { asOf })[0]!.id).toBe(plan.timeline[0]!.target);
    }
  });
  it('custom without an explicit order uses custom_priority', () => {
    const a = accts().map((d) => ({ ...d, custom_priority: { 'mid': 1, 'house': 2 }[d.id] }));
    expect(ids(debtOrder(a, 'custom', { asOf })).slice(0, 2)).toEqual(['mid', 'house']);
  });
  it('rows carry minimum, payment (planned else minimum), balance, APR, interest, payoff month', () => {
    const r = debtOrder(accts(), 'avalanche', { asOf });
    const mid = r.find((d) => d.id === 'mid')!;
    expect(mid).toMatchObject({ balance: 300_000, apr: 0.09, minimum: 15_000, payment: 25_000, interestThisMonth: 2_250, neverPaysOff: false });
    expect(mid.payoffDate).toMatch(/^2027-/);
    expect(r.find((d) => d.id === 'small-lo')).toMatchObject({ minimum: 10_000, payment: 10_000, payoffDate: '2026-06-01' }); // 5 × $100 + ~$5 interest → 6th month
  });
});
