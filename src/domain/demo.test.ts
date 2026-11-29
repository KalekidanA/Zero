import { describe, expect, it } from 'vitest';
import { compareDates, isISODate } from '../lib/date';
import { isCents } from '../lib/money';
import { debtSummary, payoffPlan } from './debt';
import { isPromoActive } from './debt/rates';
import { buildDemoData } from './demo';

const today = '2026-11-28';
const d = buildDemoData(today, { display_name: 'Me', filing_status: 'married_joint' }, new Date('2026-11-28T12:00:00Z'));

describe('demo data', () => {
  it('has the accounts PLAN 8 asks for', () => {
    const kinds = d.accounts.map((a) => a.kind);
    expect(kinds.filter((k) => k === 'credit_card')).toHaveLength(3);
    expect(kinds).toEqual(expect.arrayContaining(['checking', 'savings', 'auto_loan', 'mortgage', 'retirement']));
    expect(d.accounts.filter((a) => a.kind === 'credit_card' && isPromoActive(a, today))).toHaveLength(1);
    expect(d.accounts.find((a) => a.kind === 'mortgage')!.escrow_monthly).toBeGreaterThan(0);
    expect(d.accounts.some((a) => a.is_business)).toBe(true);
    expect(d.profile).toMatchObject({ income_type: '1099', display_name: 'Me', filing_status: 'married_joint' });
  });

  it('records are well formed', () => {
    const ids = new Set(d.accounts.map((a) => a.id));
    for (const a of d.accounts) expect(isCents(a.balance_snapshot) && a.snapshot_date === '2026-11-27').toBe(true);
    for (const t of d.transactions) {
      expect(isCents(t.amount)).toBe(true);
      expect(isISODate(t.date)).toBe(true);
      expect(compareDates(t.date, '2026-11-27')).toBeLessThan(1); // on/before the snapshot, so balances are already current
      expect(compareDates(t.date, '2026-08-01')).toBeGreaterThanOrEqual(0);
      expect(ids.has(t.account_id)).toBe(true);
      if (t.type === 'transfer') expect(ids.has(t.transfer_account_id!)).toBe(true);
    }
    const months = new Set(d.transactions.map((t) => t.date.slice(0, 7)));
    expect(months.size).toBeGreaterThanOrEqual(3);
  });

  it('debts are payable and the budget covers the plan', () => {
    const s = debtSummary(d.accounts, today);
    expect(s.debts).toHaveLength(5);
    expect(s.totals.anyNeverPaysOff).toBe(false);
    const plan = payoffPlan(d.accounts, d.profile.monthly_debt_budget!, 'avalanche', { asOf: today });
    expect(plan.ok).toBe(true);
  });

  it('is deterministic apart from ids', () => {
    const e = buildDemoData(today, {}, new Date('2026-11-28T12:00:00Z'));
    expect(e.transactions.map((t) => t.amount)).toEqual(d.transactions.map((t) => t.amount));
  });
});
