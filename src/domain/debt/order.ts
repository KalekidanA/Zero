// Debt payoff order for the Today tab — UPDATE_01 A3/B4. Ordering reuses payoffPlan's strategy rule.
import type { Account, Cents, DebtStrategy, ISODate, Rate } from '../types';
import { planDebts, strategyOrder } from './plan';
import { plannedPayment, projectDebt } from './projection';
import { aprInEffect, minimumPayment, monthlyInterest } from './rates';

export interface DebtOrderRow {
  id: string;
  name: string;
  account: Account;
  balance: Cents;
  apr: Rate;
  minimum: Cents;
  /** Planned payment if set, else the minimum. */
  payment: Cents;
  interestThisMonth: Cents;
  /** Month the debt reaches $0 at `payment` (null when it never does). */
  payoffDate: ISODate | null;
  neverPaysOff: boolean;
}

export interface DebtOrderOptions { asOf: ISODate; customOrder?: string[] }

/** All debts with a balance (mortgage included), in the chosen strategy's order. */
export function debtOrder(accounts: readonly Account[], strategy: DebtStrategy, opts: DebtOrderOptions): DebtOrderRow[] {
  const debts = strategyOrder(planDebts([...accounts], true), strategy, opts.asOf, opts.customOrder);
  return debts.map((a) => {
    const interest = monthlyInterest(a, a.balance_snapshot, opts.asOf);
    const minimum = minimumPayment(a, a.balance_snapshot, interest);
    const planned = plannedPayment(a);
    const p = projectDebt(a, planned === null ? 'minimum' : 'planned', { asOf: opts.asOf });
    return {
      id: a.id, name: a.name, account: a, balance: a.balance_snapshot, apr: aprInEffect(a, opts.asOf),
      minimum, payment: planned ?? minimum, interestThisMonth: interest, payoffDate: p.payoffDate, neverPaysOff: p.neverPaysOff,
    };
  });
}
