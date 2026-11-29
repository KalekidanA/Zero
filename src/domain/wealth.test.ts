import { describe, expect, it } from 'vitest';
import { newAccount } from './accounts';
import { fixture } from './fixtures';
import { newTransaction, withCurrentBalances } from './ledger';
import { spendableCash, unpaidMinimums } from './spendable';
import type { Account, Profile, Transaction, WealthConfig } from './types';
import { EARLY_STAGE_TIP, essentialMonthly, evaluateMilestone, trailingWindow } from './wealthEngine';

const NOW = new Date('2026-11-01T12:00:00Z');
const profile: Profile = {
  id: 'p', updated_at: NOW.toISOString(), display_name: 'T', income_type: 'w2', filing_status: 'single', state_code: 'VA',
  statement_period: 'monthly', tax_year: 2026, debt_strategy: 'avalanche', essential_monthly_estimate: 200_000,
};
const wealth: WealthConfig = { id: 'w', updated_at: NOW.toISOString(), starter_buffer_target: 150_000, emergency_fund_months: 3, has_education_goal: false };

describe('spendableCash (PLAN §4)', () => {
  const f = fixture();
  it('cash − tax reserve − starter buffer − unpaid minimums due by month end (hand-checked Oct 5)', () => {
    const accts = withCurrentBalances(f.accounts, f.txns, '2026-10-05');
    const due = unpaidMinimums(accts, f.txns, '2026-10-05');
    // Visa $1,570 @ 24%: interest round(157000·0.24·31/365) = $32.00 → min max($35, $15.70 + $32.00) = $47.70. Auto P&I $304.22.
    expect(due.map((d) => [d.account.name, d.remaining])).toEqual([['Visa', 4_770], ['Auto', 30_422]]);
    const s = spendableCash({ accounts: accts, txns: f.txns, asOf: '2026-10-05', wealth, stage: 2, essentialMonthly: 0, unpaidTaxReserve: 100_000 });
    expect(s).toMatchObject({ liquidCash: 880_000, buffer: 150_000, bufferKind: 'starter', minimumsDue: 35_192, taxReserve: 100_000 });
    expect(s.spendable).toBe(880_000 - 100_000 - 150_000 - 35_192);
  });
  it('payments made this month clear the minimum; past due dates drop off', () => {
    const accts = withCurrentBalances(f.accounts, f.txns, '2026-10-20');
    expect(unpaidMinimums(accts, f.txns, '2026-10-20').map((d) => [d.account.name, d.remaining])).toEqual([['Visa', 0]]);
  });
  it('from stage 3 the buffer is the full emergency fund', () => {
    const s = spendableCash({ accounts: [], txns: [], asOf: '2026-10-05', wealth, stage: 3, essentialMonthly: 200_000 });
    expect(s).toMatchObject({ buffer: 600_000, bufferKind: 'emergency', spendable: -600_000 });
  });
});

describe('essentialMonthly', () => {
  it('uses the estimate with < 3 months of data', () => {
    const f = fixture();
    expect(essentialMonthly(withCurrentBalances(f.accounts, f.txns, '2026-11-15'), f.txns, '2026-11-15', 200_000)).toEqual({ amount: 200_000, source: 'estimate' });
  });
  it('trailing 3-month average of essentials + principal part of minimums (hand-checked)', () => {
    const f = fixture();
    expect(trailingWindow('2027-01-15')).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    const accts = withCurrentBalances(f.accounts, f.txns, '2027-01-15');
    // essentials $1,670 / 3 = $556.67; Visa min $35 − $20.79 interest = $14.21; auto $304.22 − $48.73 = $255.49
    expect(essentialMonthly(accts, f.txns, '2027-01-15', 200_000)).toEqual({ amount: 55_667 + 1_421 + 25_549, source: 'actual' });
  });
});

describe('evaluateMilestone — ordered stages (PLAN §4)', () => {
  const asOf = '2027-01-15';
  const acct = (p: Partial<Account> & Pick<Account, 'kind'>): Account => ({ ...newAccount(p.kind, '2026-09-01', NOW, p.name ?? p.kind), ...p });
  const tx = (p: Parameters<typeof newTransaction>[0]): Transaction => newTransaction(p, NOW, `${p.date}-${p.type}-${p.amount}`);
  const cash = (c: number) => acct({ kind: 'checking', name: 'chk', balance_snapshot: c });
  const run = (accounts: Account[], txns: Transaction[] = [], w: Partial<WealthConfig> = {}) =>
    evaluateMilestone({ accounts, txns, profile, wealth: { ...wealth, ...w }, asOf });

  it('1: cash below starter buffer', () => {
    const m = run([cash(60_000)]);
    expect(m).toMatchObject({ stage: 1, name: 'Starter safety buffer', progress: 0.4, tip: EARLY_STAGE_TIP });
  });
  it('2: any non-mortgage debt; progress = principal paid / starting balance', () => {
    const f = fixture();
    const m = evaluateMilestone({ accounts: withCurrentBalances(f.accounts, f.txns, '2026-10-31'), txns: f.txns, profile: { ...profile, monthly_debt_budget: 100_000 }, wealth, asOf: '2026-10-31' });
    expect(m).toMatchObject({ stage: 2, current: 75_422, target: 75_422 + 1_076_578 });
    expect(m.debtTarget?.account.name).toBe('Visa'); // avalanche: 24% > 6%
  });
  it('3: no debts, cash below essential × months (estimate)', () => {
    expect(run([cash(500_000)])).toMatchObject({ stage: 3, target: 600_000, essential: { source: 'estimate' } });
  });
  const income = [tx({ account_id: 'chk', date: '2026-10-01', type: 'income', amount: 1_000_000 })];
  it('4: retirement contributions under 15% of gross (trailing 3 months)', () => {
    expect(run([cash(5_000_000)], income)).toMatchObject({ stage: 4, current: 0, target: 150_000 });
  });
  const roth = acct({ kind: 'retirement', name: 'roth' });
  const contrib = [...income, tx({ account_id: 'chk', date: '2026-11-03', type: 'transfer', amount: -150_000, transfer_account_id: 'roth' })];
  it('5 → 6 → 7', () => {
    const mort = acct({ kind: 'mortgage', name: 'mort', balance_snapshot: 15_000_000, original_principal: 20_000_000, apr: 0.065 });
    expect(run([cash(5_000_000), roth], contrib).stage).toBe(7);
    expect(run([cash(5_000_000), roth, mort], contrib)).toMatchObject({ stage: 6, progress: 0.25 });
    expect(run([cash(5_000_000), roth, mort], contrib, { has_education_goal: true }).stage).toBe(5);
    expect(run([cash(5_000_000), roth, mort], contrib, { has_education_goal: true, education_goal_met: true }).stage).toBe(6);
  });
  it('stage_override wins', () => {
    expect(run([cash(0)], [], { stage_override: 6 })).toMatchObject({ stage: 6, overridden: true });
  });
  it('never uses trademarked names', () => {
    for (const s of [1, 2, 3, 4, 5, 6, 7] as const) expect(run([cash(0)], [], { stage_override: s }).name).not.toMatch(/baby step|ramsey/i);
  });
});
