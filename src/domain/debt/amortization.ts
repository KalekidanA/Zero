// Installment loans — PLAN.md 3.2.
import { addMonths } from '../../lib/date';
import { isCents, roundHalfEven } from '../../lib/money';
import type { Cents, ISODate, Rate } from '../types';

export interface Row {
  n: number;
  date: ISODate;
  /** Total paid this row = interest + principal + extra. */
  payment: Cents;
  interest: Cents;
  /** Scheduled principal (may be negative under negative amortization). */
  principal: Cents;
  /** Extra principal (monthly extra + lump sums). */
  extra: Cents;
  balanceAfter: Cents;
  cumulativeInterest: Cents;
}

export interface LoanTerms {
  /** Current principal balance (for a loan mid-life, pass today's balance and remaining term). */
  principal: Cents;
  apr: Rate;
  termMonths: number;
  /** Date of row 1. */
  firstPaymentDate: ISODate;
  /** P&I payment; computed with amortizedPayment if omitted. */
  payment?: Cents;
}

export interface ScheduleOptions {
  extraPrincipalMonthly?: Cents;
  lumpSums?: { date: ISODate; amount: Cents }[];
}

export const MAX_SCHEDULE_MONTHS = 1200;

function check(principal: Cents, apr: Rate, termMonths: number): void {
  if (!isCents(principal) || principal < 0) throw new RangeError(`principal must be non-negative cents: ${principal}`);
  if (!Number.isFinite(apr) || apr < 0) throw new RangeError(`apr must be ≥ 0: ${apr}`);
  if (!Number.isInteger(termMonths) || termMonths <= 0) throw new RangeError(`termMonths must be a positive integer: ${termMonths}`);
}

/** P = L·r / (1 − (1+r)^−n), r = APR/12; apr = 0 → L / n. Rounded half-even to cents. */
export function amortizedPayment(principal: Cents, apr: Rate, termMonths: number): Cents {
  check(principal, apr, termMonths);
  if (principal === 0) return 0;
  if (apr === 0) return roundHalfEven(principal / termMonths);
  const r = apr / 12;
  return roundHalfEven((principal * r) / (1 - Math.pow(1 + r, -termMonths)));
}

export function amortizationSchedule(loan: LoanTerms, opts: ScheduleOptions = {}): Row[] {
  check(loan.principal, loan.apr, loan.termMonths);
  const payment = loan.payment ?? amortizedPayment(loan.principal, loan.apr, loan.termMonths);
  const extraMonthly = opts.extraPrincipalMonthly ?? 0;
  const lumps = [...(opts.lumpSums ?? [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const r = loan.apr / 12;
  const rows: Row[] = [];
  let balance = loan.principal;
  let cum = 0;
  let li = 0;
  for (let n = 1; balance > 0 && n <= MAX_SCHEDULE_MONTHS; n++) {
    const date = addMonths(loan.firstPaymentDate, n - 1);
    const interest = roundHalfEven(balance * r);
    const principal = Math.min(payment - interest, balance);
    let extraWanted = extraMonthly;
    while (li < lumps.length && lumps[li]!.date <= date) extraWanted += lumps[li++]!.amount;
    const extra = Math.max(0, Math.min(extraWanted, balance - principal));
    balance -= principal + extra;
    cum += interest;
    rows.push({ n, date, payment: interest + principal + extra, interest, principal, extra, balanceAfter: balance, cumulativeInterest: cum });
  }
  return rows;
}
