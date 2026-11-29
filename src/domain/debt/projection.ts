// Single-debt payoff projection — PLAN.md 3.2 (cardProjection). Works for loans too.
import { addMonths } from '../../lib/date';
import { roundHalfEven } from '../../lib/money';
import type { Account, Cents, ISODate } from '../types';
import type { Row } from './amortization';
import { defaultRateMode, isCard, isPromoActive, loanScheduledPayment, minimumPayment, monthlyInterest, type RateMode } from './rates';

export type PaymentMode = 'minimum' | 'planned' | { fixed: Cents };

export interface Projection {
  /** null when neverPaysOff. */
  months: number | null;
  payoffDate: ISODate | null;
  /** Over the simulated rows (all of them, or up to the point negative amortization was detected). */
  totalInterest: Cents;
  totalPaid: Cents;
  schedule: Row[];
  neverPaysOff: boolean;
}

export interface ProjectionOptions {
  /** Row 1 is the month containing asOf. */
  asOf: ISODate;
  rateMode?: RateMode;
}

export const MAX_PROJECTION_MONTHS = 600;

/** Planned payment: planned_payment; for loans, P&I + extra_principal_monthly; else null. */
export function plannedPayment(a: Account): Cents | null {
  if (a.planned_payment !== undefined) return a.planned_payment;
  if (!isCard(a) && a.extra_principal_monthly) {
    const p = loanScheduledPayment(a);
    if (p !== null) return p + a.extra_principal_monthly;
  }
  return null;
}

export function projectDebt(a: Account, mode: PaymentMode, opts: ProjectionOptions): Projection {
  const rateMode = opts.rateMode ?? defaultRateMode(a);
  const planned = mode === 'planned' ? plannedPayment(a) : null;
  const schedule: Row[] = [];
  let balance = a.balance_snapshot;
  let cum = 0;
  let paid = 0;
  let neverPaysOff = false;
  let n = 0;
  while (balance > 0) {
    if (n >= MAX_PROJECTION_MONTHS) { neverPaysOff = true; break; }
    n++;
    const date = addMonths(opts.asOf, n - 1);
    const interest = monthlyInterest(a, balance, date, rateMode);
    const due = balance + interest;
    const raw = mode === 'minimum' || (mode === 'planned' && planned === null)
      ? minimumPayment(a, balance, interest)
      : mode === 'planned' ? planned! : mode.fixed;
    const payment = Math.max(0, Math.min(raw, due));
    const start = balance;
    balance = due - payment;
    cum += interest;
    paid += payment;
    schedule.push({ n, date, payment, interest, principal: payment - interest, extra: 0, balanceAfter: balance, cumulativeInterest: cum });
    // Negative amortization: at the regular APR, the payment doesn't beat an average month's interest.
    if (balance > 0 && !isPromoActive(a, date) && payment <= roundHalfEven((start * (a.apr ?? 0)) / 12)) {
      neverPaysOff = true;
      break;
    }
  }
  return {
    months: neverPaysOff ? null : n,
    payoffDate: neverPaysOff ? null : addMonths(opts.asOf, Math.max(0, n - 1)),
    totalInterest: cum,
    totalPaid: paid,
    schedule,
    neverPaysOff,
  };
}

/** PLAN 3.2 name for card projections. */
export function cardProjection(card: Account, mode: PaymentMode, opts: ProjectionOptions): Projection {
  return projectDebt(card, mode, opts);
}
