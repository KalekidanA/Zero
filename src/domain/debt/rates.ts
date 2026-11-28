// Interest and minimum-payment rules — PLAN.md 3.1/3.2.
import { daysInMonth, parseISODate } from '../../lib/date';
import { roundHalfEven } from '../../lib/money';
import type { Account, Cents, ISODate, MinPaymentRule, Rate } from '../types';
import { amortizedPayment } from './amortization';

/** 'daily' = APR/365 × days in month (card default). 'monthly' = APR/12 (installment loans). */
export type RateMode = 'daily' | 'monthly';

/** Used when a card has no min_rule: the most common issuer rule (1% + interest, $25 floor). */
export const DEFAULT_CARD_MIN_RULE: MinPaymentRule = { type: 'percent_plus_interest', percent: 0.01, floor: 2_500 };

function monthKey(d: ISODate): number {
  const { y, m } = parseISODate(d);
  return y * 12 + m;
}

/** Promo applies through the month containing promo_end_date; regular APR from the month after. */
export function isPromoActive(a: Account, date: ISODate): boolean {
  return a.promo_apr !== undefined && a.promo_end_date !== undefined && monthKey(date) <= monthKey(a.promo_end_date);
}

export function aprInEffect(a: Account, date: ISODate): Rate {
  return isPromoActive(a, date) ? a.promo_apr! : (a.apr ?? 0);
}

export function isCard(a: Account): boolean {
  return a.kind === 'credit_card';
}

export function defaultRateMode(a: Account): RateMode {
  return isCard(a) ? 'daily' : 'monthly';
}

/** One month of interest on `balance` for the month containing `date`, rounded to cents. */
export function monthlyInterest(a: Account, balance: Cents, date: ISODate, rateMode: RateMode = defaultRateMode(a)): Cents {
  if (balance <= 0) return 0;
  const apr = aprInEffect(a, date);
  if (rateMode === 'monthly') return roundHalfEven((balance * apr) / 12);
  const { y, m } = parseISODate(date);
  return roundHalfEven((balance * apr * daysInMonth(y, m)) / 365);
}

export interface CardInterestOptions {
  /** Defaults to card.balance_snapshot. */
  balance?: Cents;
  /** Statement paid in full → grace period → $0. */
  paysInFull?: boolean;
  rateMode?: RateMode;
}

export function cardMonthlyInterest(card: Account, asOf: ISODate, opts: CardInterestOptions = {}): Cents {
  if (opts.paysInFull) return 0;
  return monthlyInterest(card, opts.balance ?? card.balance_snapshot, asOf, opts.rateMode ?? 'daily');
}

/** `balance` is before this month's interest. Never more than balance + interest. */
export function cardMinimumPayment(card: Account, balance: Cents, interest: Cents): Cents {
  const due = balance + interest;
  if (due <= 0) return 0;
  const rule = card.min_rule ?? DEFAULT_CARD_MIN_RULE;
  let min: Cents;
  switch (rule.type) {
    case 'percent_plus_interest': min = Math.max(rule.floor, roundHalfEven(balance * rule.percent) + interest); break;
    case 'percent': min = Math.max(rule.floor, roundHalfEven(balance * rule.percent)); break;
    case 'fixed': min = rule.amount; break;
  }
  return Math.min(min, due);
}

/** Installment P&I: scheduled_payment, else computed from original terms, else null. Escrow excluded. */
export function loanScheduledPayment(a: Account): Cents | null {
  if (a.scheduled_payment !== undefined) return a.scheduled_payment;
  if (a.original_principal !== undefined && a.term_months !== undefined && a.term_months > 0) {
    return amortizedPayment(a.original_principal, a.apr ?? 0, a.term_months);
  }
  return null;
}

/**
 * Required payment this month for any debt. Cards (or anything with a min_rule) use the card rule;
 * loans use their P&I. A loan with no known terms falls back to the default card rule.
 */
export function minimumPayment(a: Account, balance: Cents, interest: Cents): Cents {
  if (isCard(a) || a.min_rule) return cardMinimumPayment(a, balance, interest);
  const p = loanScheduledPayment(a);
  if (p === null) return cardMinimumPayment(a, balance, interest);
  return Math.min(p, Math.max(0, balance + interest));
}
