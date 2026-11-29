// Tax vault engine — PLAN.md 5. Conservative reserve on GROSS 1099/business income (no expenses subtracted),
// incremental on top of W-2 wages, annualized from YTD. Pure and deterministic; all amounts in cents.
import { daysBetween, makeISODate, type ISODate } from '../../lib/date';
import { roundHalfEven } from '../../lib/money';
import { cashFlowStatement } from '../cashflow';
import { valueSign } from '../ledger';
import type { DateRange } from '../periods';
import type { Account, Cents, FilingStatus, Profile, Rate, Transaction } from '../types';
import { taxConstantsFor, type Bracket, type TaxYearConstants } from './taxConstants';

/** Progressive tax on `taxable` (cents, clamped at 0), rounded half-even to cents. */
export function bracketTax(taxable: Cents, brackets: readonly Bracket[]): Cents {
  let left = Math.max(0, taxable), lower = 0, tax = 0;
  for (const b of brackets) {
    if (left <= 0) break;
    const width = b.upTo === null ? left : Math.min(left, b.upTo - lower);
    tax += width * b.rate;
    left -= width;
    if (b.upTo !== null) lower = b.upTo;
  }
  return roundHalfEven(tax);
}

export interface SETax {
  /** 92.35% of net SE earnings. */
  seBase: Cents;
  socialSecurity: Cents;
  medicare: Cents;
  addlMedicare: Cents;
  total: Cents;
  /** Half of the SS + Medicare parts (IRC §164(f); Additional Medicare is not deductible). */
  deductibleHalf: Cents;
}

/** SE tax on annual net SE earnings `se`, stacked on annual W-2 wages `wages`. */
export function seTax(se: Cents, wages: Cents, status: FilingStatus, c: TaxYearConstants): SETax {
  const seBase = roundHalfEven(Math.max(0, se) * c.seFactor);
  const w = Math.max(0, wages);
  const ssRoom = Math.max(0, c.ssWageBase - w); // W-2 wages use up the wage base first
  const socialSecurity = roundHalfEven(Math.min(seBase, ssRoom) * c.ssRate);
  const medicare = roundHalfEven(seBase * c.medicareRate);
  const t = c.addlMedicareThreshold[status];
  const over = Math.max(0, w + seBase - t) - Math.max(0, w - t); // only the part the SE earnings push over
  const addlMedicare = roundHalfEven(over * c.addlMedicareRate);
  return {
    seBase, socialSecurity, medicare, addlMedicare,
    total: socialSecurity + medicare + addlMedicare,
    deductibleHalf: roundHalfEven((socialSecurity + medicare) / 2),
  };
}

export interface StateRule {
  stateCode: string;
  flatRate?: Rate;
}

export interface AnnualReserve {
  /** Annualized inputs. */
  se: Cents;
  wages: Cents;
  seTax: SETax;
  federal: Cents;
  state: Cents;
  /** How the state part was worked out. */
  stateMethod: 'va' | 'flat' | 'none';
  total: Cents;
  /** total / se (0 when se is 0). */
  rate: Rate;
}

export type AnnualReserveResult = { ok: true; r: AnnualReserve; c: TaxYearConstants } | { ok: false; message: string };

/** Steps 2–5 of PLAN.md 5 on annualized amounts. */
export function annualReserve(se: Cents, wages: Cents, status: FilingStatus, year: number, state: StateRule): AnnualReserveResult {
  const k = taxConstantsFor(year, status);
  if (!k.ok) return k;
  const { c, federalStd, federalBrackets } = k;
  const G = Math.max(0, se), W = Math.max(0, wages);
  const s = seTax(G, W, status, c);
  const federal = bracketTax(W + G - s.deductibleHalf - federalStd, federalBrackets) - bracketTax(W - federalStd, federalBrackets);
  let stateTax = 0;
  let stateMethod: AnnualReserve['stateMethod'] = 'none';
  if (state.flatRate !== undefined) {
    stateMethod = 'flat';
    stateTax = roundHalfEven(Math.max(0, G - s.deductibleHalf) * state.flatRate);
  } else if (state.stateCode.toUpperCase() === 'VA') {
    // VA taxable income starts from federal AGI, so the ½SE deduction flows through.
    stateMethod = 'va';
    const vaStd = c.va.standardDeduction[status];
    stateTax = bracketTax(W + G - s.deductibleHalf - vaStd, c.va.brackets) - bracketTax(W - vaStd, c.va.brackets);
  }
  const total = s.total + federal + stateTax;
  return { ok: true, c, r: { se: G, wages: W, seTax: s, federal, state: stateTax, stateMethod, total, rate: G > 0 ? total / G : 0 } };
}

/**
 * Months of `year` elapsed by `asOf` (fractional, by day). Clamped to [1, 12] inside the year so a few
 * January days don't annualize wildly; 0 before the year starts.
 */
export function monthsElapsed(year: number, asOf: ISODate): number {
  const start = makeISODate(year, 1, 1), end = makeISODate(year, 12, 31);
  if (asOf < start) return 0;
  if (asOf >= end) return 12;
  const days = daysBetween(start, asOf) + 1;
  const inYear = daysBetween(start, end) + 1;
  return Math.min(12, Math.max(1, (days / inYear) * 12));
}

/** Which tax year a tax payment counts toward: its `tax_year`, else its calendar year — except January, which is last year's Q4. */
export function paymentTaxYear(t: Transaction): number {
  if (t.tax_year !== undefined) return t.tax_year;
  const y = Number(t.date.slice(0, 4));
  return t.date.slice(5, 7) === '01' ? y - 1 : y;
}

/** Estimated tax paid toward `year` (tax_payment transactions, value out of the paying account). */
export function taxPaidFor(txns: readonly Transaction[], accounts: readonly Account[], year: number, asOf?: ISODate): Cents {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let paid = 0;
  for (const t of txns) {
    if (t.deleted_at || t.type !== 'tax_payment' || paymentTaxYear(t) !== year) continue;
    if (asOf && t.date > asOf) continue;
    const a = byId.get(t.account_id);
    if (a) paid += -t.amount * valueSign(a.kind);
  }
  return paid;
}

export interface TaxQuarter {
  label: string;
  range: DateRange;
  /** 1099/business gross received in the window so far. */
  income: Cents;
  reserve: Cents;
  federalDue: ISODate;
  /** Only for Virginia. */
  stateDue?: ISODate;
}

// Estimated-tax windows and due dates — PLAN.md 5.
// Federal: IRC §6654(c)(2) / Form 1040-ES instructions: Apr 15, Jun 15, Sep 15, Jan 15 (next year).
// Virginia: Form 760ES instructions: May 1, Jun 15, Sep 15, Jan 15 (next year).
// A due date on a weekend/holiday moves to the next business day; that shift is not applied here.
function quarterWindows(y: number) {
  return [
    { label: 'Q1 Jan–Mar', range: { start: makeISODate(y, 1, 1), end: makeISODate(y, 3, 31) }, federalDue: makeISODate(y, 4, 15), vaDue: makeISODate(y, 5, 1) },
    { label: 'Q2 Apr–May', range: { start: makeISODate(y, 4, 1), end: makeISODate(y, 5, 31) }, federalDue: makeISODate(y, 6, 15), vaDue: makeISODate(y, 6, 15) },
    { label: 'Q3 Jun–Aug', range: { start: makeISODate(y, 6, 1), end: makeISODate(y, 8, 31) }, federalDue: makeISODate(y, 9, 15), vaDue: makeISODate(y, 9, 15) },
    { label: 'Q4 Sep–Dec', range: { start: makeISODate(y, 9, 1), end: makeISODate(y, 12, 31) }, federalDue: makeISODate(y + 1, 1, 15), vaDue: makeISODate(y + 1, 1, 15) },
  ];
}

export interface TaxVaultOk {
  status: 'ok';
  year: number;
  asOf: ISODate;
  monthsElapsed: number;
  /** YTD 1099/business gross (G) and W-2/personal income (W). */
  ytdSE: Cents;
  ytdWages: Cents;
  annual: AnnualReserve;
  /** Reserve rate applied to gross business income. */
  rate: Rate;
  ytdReserve: Cents;
  paid: Cents;
  /** ytdReserve − paid, never below 0. */
  unpaid: Cents;
  quarters: TaxQuarter[];
  nextDue: { date: ISODate; label: string } | null;
  constants: TaxYearConstants;
  /** Set when the state part is $0 because the state isn't supported and no flat rate was given. */
  stateNote?: string;
}
export type TaxVault = TaxVaultOk | { status: 'missing'; year: number; message: string };

export interface TaxVaultInput {
  txns: readonly Transaction[];
  accounts: readonly Account[];
  profile: Pick<Profile, 'filing_status' | 'state_code' | 'state_flat_rate_override' | 'tax_year'>;
  asOf: ISODate;
  /** Defaults to profile.tax_year. */
  year?: number;
}

/** The whole tax vault for one tax year (PLAN.md 5 steps 1–6). */
export function taxVault(inp: TaxVaultInput): TaxVault {
  const year = inp.year ?? inp.profile.tax_year;
  const yearEnd = makeISODate(year, 12, 31);
  const upTo = inp.asOf < yearEnd ? inp.asOf : yearEnd;
  const m = monthsElapsed(year, inp.asOf);
  const ytd = m === 0
    ? { businessIncome: 0, personalIncome: 0 }
    : cashFlowStatement(inp.txns, inp.accounts, { start: makeISODate(year, 1, 1), end: upTo });
  const G = Math.max(0, ytd.businessIncome), W = Math.max(0, ytd.personalIncome);
  const ann = (x: Cents) => (m === 0 ? 0 : roundHalfEven((x * 12) / m));
  const state: StateRule = { stateCode: inp.profile.state_code, flatRate: inp.profile.state_flat_rate_override };
  const res = annualReserve(ann(G), ann(W), inp.profile.filing_status, year, state);
  if (!res.ok) return { status: 'missing', year, message: res.message };
  const { r, c } = res;
  const ytdReserve = roundHalfEven(r.rate * G);
  const paid = taxPaidFor(inp.txns, inp.accounts, year);
  const isVA = r.stateMethod === 'va';
  const quarters: TaxQuarter[] = quarterWindows(year).map((q) => {
    const end = q.range.end < upTo ? q.range.end : upTo;
    const income = m === 0 || q.range.start > upTo
      ? 0
      : Math.max(0, cashFlowStatement(inp.txns, inp.accounts, { start: q.range.start, end }).businessIncome);
    return { label: q.label, range: q.range, income, reserve: roundHalfEven(r.rate * income), federalDue: q.federalDue, ...(isVA ? { stateDue: q.vaDue } : {}) };
  });
  const dues = quarters.flatMap((q) => [
    { date: q.federalDue, label: `federal ${q.label.slice(0, 2)}` },
    ...(q.stateDue ? [{ date: q.stateDue, label: `Virginia ${q.label.slice(0, 2)}` }] : []),
  ]).filter((d) => d.date >= inp.asOf).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    status: 'ok', year, asOf: inp.asOf, monthsElapsed: m, ytdSE: G, ytdWages: W, annual: r, rate: r.rate,
    ytdReserve, paid, unpaid: Math.max(0, ytdReserve - paid), quarters, nextDue: dues[0] ?? null, constants: c,
    ...(r.stateMethod === 'none' ? { stateNote: `No state tax rules for ${inp.profile.state_code || 'your state'} — set a flat state rate in Settings to include state tax.` } : {}),
  };
}

/**
 * Tax set-aside for a cash-flow period: the reserve rate of the tax year the period ends in × the period's
 * business income. Returns the "missing" message instead of a number when that year has no constants.
 */
export function taxSetAsideFor(txns: readonly Transaction[], accounts: readonly Account[], profile: TaxVaultInput['profile'], range: DateRange, asOf: ISODate):
  { amount: Cents; missing?: string } {
  const year = Number(range.end.slice(0, 4));
  const business = Math.max(0, cashFlowStatement(txns, accounts, range).businessIncome);
  if (business === 0) return { amount: 0 };
  const v = taxVault({ txns, accounts, profile, asOf, year });
  if (v.status === 'missing') return { amount: 0, missing: v.message };
  return { amount: roundHalfEven(v.rate * business) };
}
