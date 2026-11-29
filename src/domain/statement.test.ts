import { describe, expect, it } from 'vitest';
import { debtOrder } from './debt/order';
import { fixture } from './fixtures';
import { balanceSheet, netWorth, starterFundProgress } from './networth';
import { incomeSource, monthlyToPeriod, periodStatement } from './statement';

describe('periodStatement — October 2026 fixture', () => {
  const f = fixture();
  const s = periodStatement(f.txns, f.accounts, 'monthly', '2026-10-17', { taxSetAside: 12_345 });
  const row = (k: string) => [...s.income, ...s.expenses].find((r) => r.key === k)?.amount;
  const order = debtOrder(f.accounts, 'avalanche', { asOf: '2026-10-17' });

  it('income by source: paychecks → W-2 salary, rideshare → 1099 / rideshare', () => {
    expect(s.range).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    expect(row('income:w2')).toBe(600_000);
    expect(row('income:gig')).toBe(250_000);
    expect(s.totalIncome).toBe(850_000);
  });
  it('expenses: taxes, one row per debt (planned else minimum), living costs without interest', () => {
    expect(row('taxes')).toBe(12_345);
    expect(row(`debt:${f.auto.id}`)).toBe(30_422);
    expect(row(`debt:${f.card.id}`)).toBe(order.find((d) => d.id === f.card.id)!.minimum);
    expect(s.expenses.filter((r) => r.key.startsWith('debt:')).map((r) => r.label)).toEqual(['Visa payment', 'Auto payment']);
    expect(row('essential')).toBe(167_000 - 7_000);
    expect(row('discretionary')).toBe(10_000);
    expect(row('business')).toBe(30_000);
    expect(s.totalExpenses).toBe(s.expenses.reduce((t, r) => t + r.amount, 0));
    expect(s.netCashFlow).toBe(s.totalIncome - s.totalExpenses);
  });
  it('uses the planned payment when set', () => {
    const accts = f.accounts.map((a) => (a.id === f.card.id ? { ...a, planned_payment: 20_000 } : a));
    const p = periodStatement(f.txns, accts, 'monthly', '2026-10-17');
    expect(p.expenses.find((r) => r.key === `debt:${f.card.id}`)!.amount).toBe(20_000);
    expect(p.expenses.find((r) => r.key === 'taxes')!.amount).toBe(0);
  });
  it('debt payments scale to the period', () => {
    expect(monthlyToPeriod(30_422, 'annual')).toBe(365_064);
    expect(monthlyToPeriod(26_000, 'biweekly')).toBe(12_000);
    const y = periodStatement(f.txns, f.accounts, 'annual', '2026-10-17');
    expect(y.expenses.find((r) => r.key === `debt:${f.auto.id}`)!.amount).toBe(365_064);
  });
  it('incomeSource: business income on a business account without gig words → Business', () => {
    const t = { ...f.txns[3]!, merchant: 'Client invoice', category: 'Consulting' };
    expect(incomeSource(t, f.biz)).toBe('business');
    expect(incomeSource({ ...t, is_business: false }, f.checking)).toBe('other');
  });
});

describe('balanceSheet', () => {
  it('splits cash / investments / retirement and lists each debt; agrees with netWorth', () => {
    const f = fixture();
    const b = balanceSheet(f.accounts);
    expect(b).toMatchObject({ cash: 800_000, investments: 0, retirement: 500_000, totalAssets: 1_300_000, totalLiabilities: 1_100_000, netWorth: 200_000 });
    expect(b.liabilities.map((l) => l.name)).toEqual(['Visa', 'Auto']);
    expect(b.netWorth).toBe(netWorth(f.accounts).netWorth);
  });
});

describe('starterFundProgress', () => {
  it('personal cash toward the target, capped at 100%', () => {
    const f = fixture(); // personal checking 5,000 + savings 2,000
    expect(starterFundProgress(f.accounts, 100_000)).toEqual({ current: 700_000, target: 100_000, progress: 1 });
    expect(starterFundProgress(f.accounts, 1_400_000).progress).toBe(0.5);
    expect(starterFundProgress([], 0).progress).toBe(1);
  });
});
