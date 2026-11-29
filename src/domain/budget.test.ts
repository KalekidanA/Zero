import { describe, expect, it } from 'vitest';
import { budgetStatement, budgetTaxReserveMonthly, planBudget, budgetTaxSetAside, debtCapacity, looksLikeDebtPayment, plannedVsActual, toMonthly, toPeriod } from './budget';
import { cashFlowStatement } from './cashflow';
import { debt } from './debt/testUtils';
import { fixture } from './fixtures';
import { periodContaining } from './periods';
import { annualReserve } from './tax/engine';
import type { RecurringItem } from './types';

let n = 0;
const item = (p: Partial<RecurringItem> & Pick<RecurringItem, 'kind' | 'amount'>): RecurringItem => ({
  id: `i${++n}`, updated_at: '2026-11-01T00:00:00.000Z', name: `item ${n}`, frequency: 'monthly', anchor_date: '2026-11-01',
  category: '', is_essential: false, is_business: false, active: true, ...p,
});
const asOf = '2026-11-29';

describe('toMonthly — exact factors, rounded half-even at the end', () => {
  it('each frequency', () => {
    expect(toMonthly(100_000, 'weekly')).toBe(433_333);      // ×52/12 = 433,333.33
    expect(toMonthly(100_000, 'biweekly')).toBe(216_667);    // ×26/12 = 216,666.67
    expect(toMonthly(100_000, 'semimonthly')).toBe(200_000); // ×2
    expect(toMonthly(100_000, 'monthly')).toBe(100_000);
    expect(toMonthly(100_000, 'quarterly')).toBe(33_333);    // ÷3
    expect(toMonthly(100_000, 'annual')).toBe(8_333);        // ÷12
    expect(toMonthly(6, 'annual')).toBe(0);                  // 0.5 → even (0)
    expect(toMonthly(18, 'annual')).toBe(2);                 // 1.5 → even (2)
  });
  it('$2,000 bi-weekly = $4,333.33 a month', () => {
    expect(toMonthly(200_000, 'biweekly')).toBe(433_333);
  });
  it('toPeriod: bi-weekly = ×12/26, annual = ×12', () => {
    expect(toPeriod(433_333, 'biweekly')).toBe(200_000);
    expect(toPeriod(100_000, 'monthly')).toBe(100_000);
    expect(toPeriod(100_000, 'annual')).toBe(1_200_000);
  });
});

describe('debtCapacity', () => {
  const card = debt({ id: 'card', name: 'Visa', kind: 'credit_card', balance_snapshot: 100_000, apr: 0.24, min_rule: { type: 'fixed', amount: 5_000 } });
  const auto = debt({ id: 'auto', name: 'Auto', kind: 'auto_loan', balance_snapshot: 1_000_000, apr: 0.06, scheduled_payment: 30_000 });
  const budget = [
    item({ kind: 'income', amount: 200_000, frequency: 'biweekly', name: 'Paycheck' }),                       // 4,333.33
    item({ kind: 'income', amount: 50_000, frequency: 'weekly', name: 'Rideshare', is_business: true }),       // 2,166.67
    item({ kind: 'expense', amount: 150_000, name: 'Rent', is_essential: true }),
    item({ kind: 'expense', amount: 30_000, frequency: 'semimonthly', name: 'Groceries', is_essential: true }), // 600
    item({ kind: 'expense', amount: 12_000, frequency: 'annual', name: 'Streaming' }),                        // 10
    item({ kind: 'expense', amount: 30_000, frequency: 'quarterly', name: 'Car upkeep', is_business: true }),  // 100
  ];

  it('income − tax − living = available; − minimums = extra to the focus debt', () => {
    const tax = budgetTaxSetAside(budget, 0.25);
    expect(tax).toBe(54_167); // 216,667 × 25% = 54,166.75
    const c = debtCapacity(budget, [card, auto], tax, { asOf, strategy: 'avalanche' });
    expect(c).toMatchObject({ income: 650_000, businessIncome: 216_667, essential: 210_000, discretionary: 1_000, business: 10_000, living: 221_000 });
    expect(c.available).toBe(650_000 - 54_167 - 221_000);
    expect(c.minimums).toBe(35_000);
    expect(c.extra).toBe(c.available - 35_000);
    expect(c.shortfall).toBe(0);
    expect(c.focus).toEqual({ id: 'card', name: 'Visa' });
    expect(debtCapacity(budget, [card, auto], tax, { asOf, strategy: 'snowball' }).focus!.id).toBe('card');
  });
  it('planBudget: the Debt tab plan excludes the mortgage minimum unless the mortgage is included', () => {
    const house = debt({ id: 'house', kind: 'mortgage', balance_snapshot: 20_000_000, apr: 0.065, scheduled_payment: 130_000 });
    const c = debtCapacity([item({ kind: 'income', amount: 600_000 })], [card, house], 0, { asOf });
    expect(c).toMatchObject({ available: 600_000, minimums: 135_000, mortgageMinimums: 130_000 });
    expect(planBudget(c, true)).toBe(600_000);
    expect(planBudget(c, false)).toBe(470_000);
  });
  it('shortfall when available is less than the minimums', () => {
    const tight = [item({ kind: 'income', amount: 300_000 }), item({ kind: 'expense', amount: 280_000, is_essential: true })];
    const c = debtCapacity(tight, [card, auto], 0, { asOf });
    expect(c).toMatchObject({ available: 20_000, minimums: 35_000, extra: 0, shortfall: 15_000 });
  });
  it('zero income: available is minus living costs; shortfall covers it plus minimums', () => {
    const c = debtCapacity([item({ kind: 'expense', amount: 50_000, is_essential: true })], [card], 0, { asOf });
    expect(c).toMatchObject({ income: 0, available: -50_000, minimums: 5_000, extra: 0, shortfall: 55_000, hasBudget: true });
    expect(debtCapacity([], [], 0, { asOf })).toMatchObject({ hasBudget: false, available: 0, minimums: 0, shortfall: 0, focus: null });
  });
  it('inactive and deleted items are ignored', () => {
    const c = debtCapacity([
      item({ kind: 'income', amount: 100_000 }),
      item({ kind: 'income', amount: 999_999, active: false }),
      item({ kind: 'expense', amount: 999_999, deleted_at: '2026-11-02T00:00:00.000Z' }),
    ], [], 0, { asOf });
    expect(c).toMatchObject({ income: 100_000, living: 0, available: 100_000 });
  });
});

describe('budgetStatement / plannedVsActual / hint', () => {
  it('statement rows come from the budget, scaled to the period; debt rows from accounts', () => {
    const card = debt({ id: 'card', name: 'Visa', kind: 'credit_card', balance_snapshot: 100_000, apr: 0.24, min_rule: { type: 'fixed', amount: 5_000 } });
    const items = [item({ kind: 'income', amount: 200_000, frequency: 'biweekly', name: 'Paycheck' }), item({ kind: 'expense', amount: 130_000, is_essential: true })];
    const s = budgetStatement(items, [card], 'biweekly', asOf, { biweeklyAnchor: '2026-11-20', taxSetAsideMonthly: 0 });
    expect(s.range).toEqual({ start: '2026-11-20', end: '2026-12-03' });
    expect(s.income).toEqual([{ key: `income:${items[0]!.id}`, label: 'Paycheck', amount: 200_000 }]);
    expect(s.expenses.find((r) => r.key === 'debt:card')!.amount).toBe(toPeriod(5_000, 'biweekly'));
    expect(s.expenses.find((r) => r.key === 'essential')!.amount).toBe(60_000);
    expect(s.netCashFlow).toBe(s.totalIncome - s.totalExpenses);
  });
  it('planned vs actual for a period excludes debt payments and interest', () => {
    const f = fixture();
    const cf = cashFlowStatement(f.txns, f.accounts, periodContaining('monthly', '2026-10-17'), { taxSetAside: 10_000 });
    const p = plannedVsActual({ income: 800_000, taxSetAside: 10_000, living: 200_000 }, cf, 'monthly');
    expect(p).toMatchObject({ plannedIncome: 800_000, actualIncome: 850_000, plannedExpenses: 210_000, actualExpenses: 10_000 + 160_000 + 10_000 + 30_000 });
    expect(p.incomeDiff).toBe(50_000);
    expect(p.expenseDiff).toBe(0);
  });
  it('flags expense names that are debt payments', () => {
    for (const s of ['Car payment', 'credit card', 'Mortgage', 'Student loan']) expect(looksLikeDebtPayment(s)).toBe(true);
    for (const s of ['Rent', 'Groceries', 'Car insurance']) expect(looksLikeDebtPayment(s)).toBe(false);
  });
});

describe('budgetTaxReserveMonthly', () => {
  const profile = { filing_status: 'single' as const, tax_year: 2026, state_code: 'VA', state_flat_rate_override: undefined };
  it('0 without 1099/business income; else the engine rate on annualized budget income × monthly business income', () => {
    expect(budgetTaxReserveMonthly([item({ kind: 'income', amount: 500_000 })], profile)).toEqual({ amount: 0 });
    const items = [item({ kind: 'income', amount: 500_000, is_business: true }), item({ kind: 'income', amount: 200_000 })];
    const r = annualReserve(6_000_000, 2_400_000, 'single', 2026, { stateCode: 'VA' });
    if (!r.ok) throw new Error(r.message);
    expect(budgetTaxReserveMonthly(items, profile).amount).toBe(budgetTaxSetAside(items, r.r.rate));
    expect(budgetTaxReserveMonthly(items, { ...profile, tax_year: 1999 }).missing).toBeTruthy();
  });
});
