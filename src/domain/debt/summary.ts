// Per-debt and total figures for the Debt tab — PLAN.md 3.2 (debtSummary) / 3.4.
import { daysInMonth, parseISODate } from '../../lib/date';
import { roundHalfEven } from '../../lib/money';
import type { Account, AccountKind, Cents, ISODate, Rate } from '../types';
import { DEBT_KINDS } from '../types';
import { plannedPayment, projectDebt, type Projection } from './projection';
import { aprInEffect, isCard, isPromoActive, minimumPayment, monthlyInterest } from './rates';

export interface PayoffSummary {
  months: number | null;
  payoffDate: ISODate | null;
  totalInterest: Cents;
  neverPaysOff: boolean;
}

export interface PerDebt {
  id: string;
  name: string;
  kind: AccountKind;
  balance: Cents;
  /** APR in effect this month. */
  apr: Rate;
  /** Set while a promo APR applies. */
  promoUntil: ISODate | null;
  interestThisMonth: Cents;
  minPayment: Cents;
  /** minPayment − interest; ≤ 0 means the minimum doesn't touch principal. */
  principalPortionOfMin: Cents;
  /** balance / credit_limit for cards (decimal), else null. */
  utilization: number | null;
  atMinimum: PayoffSummary;
  /** null when no planned payment is set. */
  atPlanned: PayoffSummary | null;
  /** atMinimum − atPlanned total interest; null unless both pay off. */
  interestSaved: Cents | null;
}

export interface DebtTotals {
  totalDebt: Cents;
  totalMonthlyInterest: Cents;
  totalDailyInterest: Cents;
  totalMinimums: Cents;
  /** Balance-weighted APR in effect. */
  weightedAvgApr: Rate;
  /** Sum of remaining interest at each debt's planned payment (minimum if none); null if any never pays off. */
  totalRemainingInterest: Cents | null;
  anyNeverPaysOff: boolean;
}

function brief(p: Projection): PayoffSummary {
  return { months: p.months, payoffDate: p.payoffDate, totalInterest: p.totalInterest, neverPaysOff: p.neverPaysOff };
}

export function debtSummary(accounts: Account[], asOf: ISODate): { debts: PerDebt[]; totals: DebtTotals } {
  const live = accounts.filter((a) => !a.deleted_at && DEBT_KINDS.includes(a.kind) && a.balance_snapshot > 0);
  const debts: PerDebt[] = live.map((a) => {
    const balance = a.balance_snapshot;
    const interest = monthlyInterest(a, balance, asOf);
    const min = minimumPayment(a, balance, interest);
    const atMinimum = brief(projectDebt(a, 'minimum', { asOf }));
    const atPlanned = plannedPayment(a) === null ? null : brief(projectDebt(a, 'planned', { asOf }));
    return {
      id: a.id,
      name: a.name,
      kind: a.kind,
      balance,
      apr: aprInEffect(a, asOf),
      promoUntil: isPromoActive(a, asOf) ? a.promo_end_date! : null,
      interestThisMonth: interest,
      minPayment: min,
      principalPortionOfMin: min - interest,
      utilization: isCard(a) && a.credit_limit ? balance / a.credit_limit : null,
      atMinimum,
      atPlanned,
      interestSaved: atPlanned && !atPlanned.neverPaysOff && !atMinimum.neverPaysOff
        ? atMinimum.totalInterest - atPlanned.totalInterest
        : null,
    };
  });
  debts.sort((x, y) => y.interestThisMonth - x.interestThisMonth || y.balance - x.balance);

  const sum = (f: (d: PerDebt) => number) => debts.reduce((s, d) => s + f(d), 0);
  const totalDebt = sum((d) => d.balance);
  const totalMonthlyInterest = sum((d) => d.interestThisMonth);
  const { y, m } = parseISODate(asOf);
  const effective = debts.map((d) => d.atPlanned ?? d.atMinimum);
  const anyNeverPaysOff = effective.some((p) => p.neverPaysOff);
  return {
    debts,
    totals: {
      totalDebt,
      totalMonthlyInterest,
      totalDailyInterest: roundHalfEven(totalMonthlyInterest / daysInMonth(y, m)),
      totalMinimums: sum((d) => d.minPayment),
      weightedAvgApr: totalDebt === 0 ? 0 : sum((d) => d.balance * d.apr) / totalDebt,
      totalRemainingInterest: anyNeverPaysOff ? null : effective.reduce((s, p) => s + p.totalInterest, 0),
      anyNeverPaysOff,
    },
  };
}
