import { describe, expect, it } from 'vitest';
import { cashFlowStatement } from './cashflow';
import { fixture } from './fixtures';
import { netWorth, personalLiquidCash } from './networth';
import { periodContaining, shiftPeriod } from './periods';
import { withCurrentBalances } from './ledger';

describe('cashFlowStatement — hand-checked October 2026 (PLAN §4)', () => {
  const f = fixture();
  const oct = periodContaining('monthly', '2026-10-17');
  const cf = cashFlowStatement(f.txns, f.accounts, oct);
  it('income splits personal (W-2) vs business', () => {
    expect(cf.personalIncome).toBe(600_000);
    expect(cf.businessIncome).toBe(250_000);
    expect(cf.grossIncome).toBe(850_000);
  });
  it('essential = groceries 400 + rent 1,200 + card interest 20 + loan interest 50', () => {
    expect(cf.essential).toBe(167_000);
    expect(cf.essentialInterest).toBe(7_000);
  });
  it('discretionary nets refunds; business opex separate', () => {
    expect(cf.discretionary).toBe(10_000); // 150 − 50
    expect(cf.business).toBe(30_000);
  });
  it('transfers, adjustments, tax payments, deleted and out-of-range rows are excluded from net', () => {
    expect(cf.netCashFlow).toBe(850_000 - 167_000 - 10_000 - 30_000); // $6,430.00
    expect(cf.debtPrincipalPaid).toBe(75_422); // 500 card + 254.22 auto principal
    expect(cf.taxPaid).toBe(80_000);
  });
  it('subtracts the tax set-aside when given', () => {
    expect(cashFlowStatement(f.txns, f.accounts, oct, { taxSetAside: 100_000 }).netCashFlow).toBe(543_000);
  });
  it('annual and bi-weekly windows', () => {
    expect(cashFlowStatement(f.txns, f.accounts, periodContaining('annual', '2026-03-01')).netCashFlow).toBe(643_000 + 99_900 - 99_900); // + Sep 30 income − Nov 2 expense
    const bw = periodContaining('biweekly', '2026-10-05', '2026-09-28'); // Sep 28 – Oct 11
    expect(bw).toEqual({ start: '2026-09-28', end: '2026-10-11' });
    expect(cashFlowStatement(f.txns, f.accounts, bw).grossIncome).toBe(99_900 + 300_000 + 250_000);
  });
});

describe('periods', () => {
  it('monthly / annual / bi-weekly containing + shifting', () => {
    expect(periodContaining('monthly', '2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(shiftPeriod('monthly', periodContaining('monthly', '2026-01-31'), 1)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(shiftPeriod('annual', periodContaining('annual', '2026-06-01'), -1)).toEqual({ start: '2025-01-01', end: '2025-12-31' });
    expect(periodContaining('biweekly', '2026-09-27', '2026-09-28')).toEqual({ start: '2026-09-14', end: '2026-09-27' }); // before anchor
    expect(shiftPeriod('biweekly', { start: '2026-09-28', end: '2026-10-11' }, 1, '2026-09-28')).toEqual({ start: '2026-10-12', end: '2026-10-25' });
  });
});

describe('netWorth', () => {
  it('cash + investments − debts, split personal / business (hand-checked)', () => {
    const f = fixture();
    const nw = netWorth(withCurrentBalances(f.accounts, f.txns, '2026-10-31'));
    expect(nw).toMatchObject({ cash: 1_340_812, investments: 500_000, debt: 1_076_578, netWorth: 764_234 });
    expect(nw.personal.netWorth).toBe(524_234);
    expect(nw.business).toEqual({ cash: 240_000, investments: 0, debt: 0, netWorth: 240_000 });
    expect(personalLiquidCash(withCurrentBalances(f.accounts, f.txns, '2026-10-31'))).toBe(1_100_812);
  });
});
