import { describe, expect, it } from 'vitest';
import { newAccount } from '../accounts';
import { newTransaction } from '../ledger';
import type { Account, Profile, Transaction } from '../types';
import { annualReserve, bracketTax, monthsElapsed, paymentTaxYear, seTax, taxPaidFor, taxSetAsideFor, taxVault } from './engine';
import { TAX_CONSTANTS, taxConstantsFor } from './taxConstants';

const C26 = TAX_CONSTANTS[2026]!;
const VA = { stateCode: 'VA' };
const NOW = new Date('2026-11-01T12:00:00Z');
let n = 0;
const id = () => `t-${++n}`;

function book() {
  const checking: Account = { ...newAccount('checking', '2025-12-31', NOW, id()), name: 'Checking', balance_snapshot: 1_000_000 };
  const biz: Account = { ...newAccount('checking', '2025-12-31', NOW, id()), name: 'Biz', is_business: true, balance_snapshot: 0 };
  const card: Account = { ...newAccount('credit_card', '2025-12-31', NOW, id()), name: 'Card', balance_snapshot: 0 };
  return { checking, biz, card, accounts: [checking, biz, card] };
}
const t = (p: Parameters<typeof newTransaction>[0]): Transaction => newTransaction(p, NOW, id());
const profile = (p: Partial<Profile> = {}) => ({ filing_status: 'single' as const, state_code: 'VA', tax_year: 2026, ...p });

describe('taxConstants', () => {
  it('every 2026 value is flagged unverified until checked', () => {
    expect(C26.VERIFIED).toBe(false);
    expect(TAX_CONSTANTS[2027]!.VERIFIED).toBe(false);
  });
  it('PLAN §5 starting values for 2026 are intact', () => {
    expect(C26.ssWageBase).toBe(18_450_000);
    expect(C26.federal.standardDeduction).toEqual({ single: 1_610_000, married_separate: 1_610_000, married_joint: 3_220_000, head_household: 2_415_000 });
    expect(C26.federal.brackets.single!.map((b) => b.upTo)).toEqual([1_240_000, 5_040_000, 10_570_000, 20_177_500, 25_622_500, 64_060_000, null]);
    const mfj = C26.federal.brackets.married_joint!.map((b) => b.upTo);
    expect(mfj.slice(0, 5)).toEqual(C26.federal.brackets.single!.slice(0, 5).map((b) => b.upTo! * 2));
    expect(mfj[5]).toBe(76_870_000);
  });
  it('missing year / status → "tax constants missing" instead of guessing', () => {
    expect(taxConstantsFor(2025, 'single')).toEqual({ ok: false, message: 'tax constants missing for 2025' });
    expect(taxConstantsFor(2027, 'head_household').ok).toBe(false);
    expect(taxConstantsFor(2027, 'single').ok).toBe(true);
  });
});

describe('bracketTax', () => {
  const va = C26.va.brackets;
  it('VA bracket boundaries at $3,000, $5,000, $17,000', () => {
    expect(bracketTax(300_000, va)).toBe(6_000); // 2% × 3,000 = $60
    expect(bracketTax(300_100, va)).toBe(6_003); // + 3% × $1
    expect(bracketTax(500_000, va)).toBe(12_000); // 60 + 3% × 2,000 = $120
    expect(bracketTax(500_100, va)).toBe(12_005); // + 5% × $1
    expect(bracketTax(1_700_000, va)).toBe(72_000); // 120 + 5% × 12,000 = $720
    expect(bracketTax(1_700_100, va)).toBe(72_006); // + 5.75% × $1 = 5.75¢ → 6¢ (half-even rounds .75 up)
  });
  it('zero and negative taxable income → $0', () => {
    expect(bracketTax(0, va)).toBe(0);
    expect(bracketTax(-500_000, C26.federal.brackets.single!)).toBe(0);
  });
});

describe('seTax', () => {
  it('$60k 1099, no W-2 (hand-checked)', () => {
    // 60,000 × 0.9235 = 55,410.00; × 12.4% = 6,870.84; × 2.9% = 1,606.89; total 8,477.73; half = 4,238.865 → 4,238.86 (half-even)
    const s = seTax(6_000_000, 0, 'single', C26);
    expect(s).toEqual({ seBase: 5_541_000, socialSecurity: 687_084, medicare: 160_689, addlMedicare: 0, total: 847_773, deductibleHalf: 423_886 });
  });
  it('Social Security cap applies when W-2 + SE > wage base', () => {
    // room = 184,500 − 150,000 = 34,500 → SS = 34,500 × 12.4% = 4,278.00 (not 6,870.84)
    const s = seTax(6_000_000, 15_000_000, 'single', C26);
    expect(s.socialSecurity).toBe(427_800);
    expect(s.medicare).toBe(160_689); // Medicare has no cap
    // W-2 above the base → no SS on SE at all
    expect(seTax(6_000_000, 20_000_000, 'single', C26).socialSecurity).toBe(0);
  });
  it('Additional Medicare 0.9% only on the part SE earnings push over the threshold', () => {
    // 190,000 + 55,410 − 200,000 = 45,410 × 0.9% = 408.69
    expect(seTax(6_000_000, 19_000_000, 'single', C26).addlMedicare).toBe(40_869);
    // MFJ threshold $250k → 190,000 + 55,410 = 245,410 < 250,000 → 0
    expect(seTax(6_000_000, 19_000_000, 'married_joint', C26).addlMedicare).toBe(0);
  });
});

describe('annualReserve', () => {
  it('$60k 1099 single, no W-2, VA (hand-checked)', () => {
    const res = annualReserve(6_000_000, 0, 'single', 2026, VA);
    if (!res.ok) throw new Error(res.message);
    // Federal: 60,000 − 4,238.86 − 16,100 = 39,661.14 → 1,240 + 12% × 27,261.14 = 4,511.34
    expect(res.r.federal).toBe(451_134);
    // VA: 60,000 − 4,238.86 − 8,750 = 47,011.14 → 720 + 5.75% × 30,011.14 = 2,445.64
    expect(res.r.state).toBe(244_564);
    expect(res.r.total).toBe(847_773 + 451_134 + 244_564);
    expect(res.r.rate).toBeCloseTo(1_543_471 / 6_000_000, 12);
  });
  it('1099 is stacked on top of W-2: higher wages → higher federal increment', () => {
    const alone = annualReserve(2_000_000, 0, 'single', 2026, VA);
    const stacked = annualReserve(2_000_000, 9_000_000, 'single', 2026, VA);
    if (!alone.ok || !stacked.ok) throw new Error('missing');
    expect(stacked.r.federal).toBeGreaterThan(alone.r.federal);
    // $90k wages − 16,100 = 73,900 (22% bracket); +20,000 − ½SE ($1,412.96) → $92,487.04, all within 22%
    expect(stacked.r.seTax.deductibleHalf).toBe(141_296); // (2,290.28 + 535.63) / 2 = 1,412.955 → half-even 1,412.96
    expect(Math.abs(stacked.r.federal - (2_000_000 - 141_296) * 0.22)).toBeLessThanOrEqual(1);
  });
  it('flat state override replaces VA; unsupported state → $0 state with method none', () => {
    const flat = annualReserve(6_000_000, 0, 'single', 2026, { stateCode: 'VA', flatRate: 0.05 });
    const none = annualReserve(6_000_000, 0, 'single', 2026, { stateCode: 'TX' });
    if (!flat.ok || !none.ok) throw new Error('missing');
    expect(flat.r.stateMethod).toBe('flat');
    expect(flat.r.state).toBe(Math.round((6_000_000 - 423_886) * 0.05));
    expect(none.r.state).toBe(0);
    expect(none.r.stateMethod).toBe('none');
  });
  it('zero income → $0', () => {
    const res = annualReserve(0, 0, 'single', 2026, VA);
    if (!res.ok) throw new Error(res.message);
    expect(res.r.total).toBe(0);
    expect(res.r.rate).toBe(0);
  });
});

describe('monthsElapsed / payment attribution', () => {
  it('annualization months', () => {
    expect(monthsElapsed(2026, '2025-12-31')).toBe(0);
    expect(monthsElapsed(2026, '2026-01-03')).toBe(1); // clamped
    expect(monthsElapsed(2026, '2026-07-02')).toBeCloseTo((183 / 365) * 12, 10);
    expect(monthsElapsed(2026, '2026-12-31')).toBe(12);
    expect(monthsElapsed(2026, '2027-03-01')).toBe(12);
  });
  it('January payments count toward last year unless tax_year says otherwise', () => {
    expect(paymentTaxYear(t({ account_id: 'x', date: '2027-01-14', type: 'tax_payment' }))).toBe(2026);
    expect(paymentTaxYear(t({ account_id: 'x', date: '2026-04-15', type: 'tax_payment' }))).toBe(2026);
    expect(paymentTaxYear(t({ account_id: 'x', date: '2026-04-15', type: 'tax_payment', tax_year: 2025 }))).toBe(2025);
  });
});

describe('taxVault', () => {
  it('zero income → $0 reserve', () => {
    const { accounts } = book();
    const v = taxVault({ txns: [], accounts, profile: profile(), asOf: '2026-11-28' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.ytdReserve).toBe(0);
    expect(v.unpaid).toBe(0);
  });
  it('W-2 only → $0 reserve', () => {
    const { accounts, checking } = book();
    const txns = [t({ account_id: checking.id, date: '2026-03-01', type: 'income', amount: 5_000_000, merchant: 'Employer' })];
    const v = taxVault({ txns, accounts, profile: profile(), asOf: '2026-11-28' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.ytdWages).toBe(5_000_000);
    expect(v.ytdReserve).toBe(0);
  });
  it('$60k 1099 over the full year matches annualReserve; payments reduce the unpaid reserve', () => {
    const { accounts, biz, checking } = book();
    const txns = [
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => t({ account_id: biz.id, date: `2026-${String(m).padStart(2, '0')}-10`, type: 'income', amount: 500_000, is_business: true })),
      t({ account_id: checking.id, date: '2026-04-15', type: 'tax_payment', amount: -300_000, merchant: 'IRS' }),
      t({ account_id: checking.id, date: '2027-01-15', type: 'tax_payment', amount: -100_000, merchant: 'IRS' }), // Q4 → 2026
      t({ account_id: checking.id, date: '2026-05-01', type: 'tax_payment', amount: -50_000, tax_year: 2025 }), // last year's
    ];
    const v = taxVault({ txns, accounts, profile: profile(), asOf: '2027-01-20' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.monthsElapsed).toBe(12);
    expect(v.ytdSE).toBe(6_000_000);
    expect(v.ytdReserve).toBe(1_543_471);
    expect(v.paid).toBe(400_000);
    expect(v.unpaid).toBe(1_143_471);
    expect(v.quarters.map((q) => q.income)).toEqual([1_500_000, 1_000_000, 1_500_000, 2_000_000]);
    expect(v.quarters.reduce((s, q) => s + q.reserve, 0)).toBeCloseTo(v.ytdReserve, -1); // per-quarter rounding
    expect(v.nextDue).toBeNull(); // all 2026 due dates have passed
    expect(taxPaidFor(txns, accounts, 2025)).toBe(50_000);
  });
  it('mid-year: annualizes YTD, quarter due dates, next due date (federal vs VA)', () => {
    const { accounts, biz } = book();
    const txns = [t({ account_id: biz.id, date: '2026-02-10', type: 'income', amount: 1_000_000, is_business: true })];
    const v = taxVault({ txns, accounts, profile: profile(), asOf: '2026-04-20' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.annual.se).toBe(Math.round((1_000_000 * 12) / v.monthsElapsed));
    expect(v.quarters.map((q) => [q.federalDue, q.stateDue])).toEqual([
      ['2026-04-15', '2026-05-01'], ['2026-06-15', '2026-06-15'], ['2026-09-15', '2026-09-15'], ['2027-01-15', '2027-01-15'],
    ]);
    expect(v.nextDue).toEqual({ date: '2026-05-01', label: 'Virginia Q1' });
    expect(v.quarters[1]!.income).toBe(0);
  });
  it('card-paid business income still counts; refunds can’t make G negative', () => {
    const { accounts, biz } = book();
    const txns = [t({ account_id: biz.id, date: '2026-02-10', type: 'income', amount: -50_000, is_business: true })];
    const v = taxVault({ txns, accounts, profile: profile(), asOf: '2026-04-20' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.ytdSE).toBe(0);
    expect(v.ytdReserve).toBe(0);
  });
  it('missing constants → status missing with the required message', () => {
    const { accounts } = book();
    const v = taxVault({ txns: [], accounts, profile: profile({ tax_year: 2028 }), asOf: '2026-11-28' });
    expect(v).toEqual({ status: 'missing', year: 2028, message: 'tax constants missing for 2028' });
  });
  it('unsupported state without a flat rate gets a note', () => {
    const { accounts } = book();
    const v = taxVault({ txns: [], accounts, profile: profile({ state_code: 'TX' }), asOf: '2026-11-28' });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(v.stateNote).toMatch(/TX/);
    expect(v.nextDue?.label).toBe('federal Q4');
  });
});

describe('taxSetAsideFor (cash flow line)', () => {
  it('reserve rate × the period’s business income; 0 when there is none', () => {
    const { accounts, biz, checking } = book();
    const txns = [
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => t({ account_id: biz.id, date: `2026-${String(m).padStart(2, '0')}-10`, type: 'income', amount: 500_000, is_business: true })),
      t({ account_id: checking.id, date: '2026-10-01', type: 'income', amount: 400_000 }),
    ];
    const oct = { start: '2026-10-01', end: '2026-10-31' };
    const v = taxVault({ txns, accounts, profile: profile(), asOf: '2027-01-02', year: 2026 });
    if (v.status !== 'ok') throw new Error(v.message);
    expect(taxSetAsideFor(txns, accounts, profile(), oct, '2027-01-02')).toEqual({ amount: Math.round(v.rate * 500_000) });
    expect(taxSetAsideFor([], accounts, profile(), oct, '2027-01-02')).toEqual({ amount: 0 });
  });
});
