import { describe, expect, it } from 'vitest';
import { compareStrategies } from './plan';
import { projectDebt } from './projection';
import { currentTarget, firstClearedName, strategyTakeaway, whatIfProjection } from './insights';
import { debt } from './testUtils';

const asOf = '2026-01-15';

describe('whatIfProjection', () => {
  const card = debt({ kind: 'credit_card', balance_snapshot: 500_000, apr: 0.24, planned_payment: 20_000 });

  it('no change → zero savings and same schedule', () => {
    const r = whatIfProjection(card, {}, asOf);
    expect(r.monthsSaved).toBe(0);
    expect(r.interestSaved).toBe(0);
    expect(r.scenario.schedule).toEqual(r.baseline.schedule);
  });

  it('higher monthly payment saves months and interest', () => {
    const r = whatIfProjection(card, { monthly: 40_000 }, asOf);
    expect(r.monthsSaved).toBeGreaterThan(0);
    expect(r.interestSaved).toBeGreaterThan(0);
    expect(r.scenario).toEqual(projectDebt(card, { fixed: 40_000 }, { asOf }));
  });

  it('lump sum reduces the balance now and is counted in total paid', () => {
    const r = whatIfProjection(card, { lumpSum: 100_000 }, asOf);
    expect(r.scenario.schedule[0]!.interest).toBeLessThan(r.baseline.schedule[0]!.interest);
    expect(r.interestSaved).toBeGreaterThan(0);
    expect(r.scenarioTotalPaid).toBe(r.scenario.totalPaid + 100_000);
    // Lump sum larger than the balance pays it off; nothing left to project.
    const all = whatIfProjection(card, { lumpSum: 9_999_999 }, asOf);
    expect(all.scenario.months).toBe(0);
    expect(all.scenarioTotalPaid).toBe(500_000);
  });

  it('payment below interest → neverPaysOff, savings null', () => {
    const r = whatIfProjection(card, { monthly: 5_000 }, asOf);
    expect(r.scenario.neverPaysOff).toBe(true);
    expect(r.interestSaved).toBeNull();
  });
});

describe('strategy takeaway + target', () => {
  const big = debt({ id: 'big', name: 'Big card', kind: 'credit_card', balance_snapshot: 800_000, apr: 0.29 });
  const small = debt({ id: 'small', name: 'Small loan', kind: 'personal_loan', balance_snapshot: 100_000, apr: 0.08, scheduled_payment: 5_000 });

  it('describes interest saved and first-cleared difference', () => {
    const c = compareStrategies([big, small], 60_000, { asOf });
    expect(c.interestSavedVsSnowball).toBeGreaterThan(0);
    const t = strategyTakeaway(c);
    expect(t).toMatch(/^Avalanche saves \$[\d,]+\.\d\d in interest; Snowball clears your first debt \d+ months? sooner/);
    expect(firstClearedName(c.snowball)).toBe('Small loan');
  });

  it('empty takeaway when a plan fails', () => {
    expect(strategyTakeaway(compareStrategies([big, small], 100, { asOf }))).toBe('');
  });

  it('current target follows the strategy', () => {
    expect(currentTarget([big, small], 60_000, 'avalanche', { asOf })!.account.id).toBe('big');
    expect(currentTarget([big, small], 60_000, 'snowball', { asOf })!.account.id).toBe('small');
    expect(currentTarget([big, small], undefined, 'snowball', { asOf })).toBeNull();
    expect(currentTarget([big, small], 100, 'snowball', { asOf })).toBeNull();
  });
});
