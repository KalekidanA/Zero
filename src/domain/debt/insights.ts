// Debt tab helpers built on the Phase 1 math — PLAN.md 3.4 (what-if, takeaway, current target).
import { formatCents } from '../../lib/money';
import type { Account, Cents, DebtStrategy, ISODate } from '../types';
import { payoffPlan, type PlanOptions, type PlanResult, type StrategyComparison } from './plan';
import { projectDebt, type Projection } from './projection';

export interface WhatIf {
  /** Monthly payment to test; omit to keep the planned (or minimum) payment. */
  monthly?: Cents;
  /** One-time extra payment applied now. */
  lumpSum?: Cents;
}

export interface WhatIfResult {
  baseline: Projection;
  scenario: Projection;
  /** Includes the lump sum. */
  scenarioTotalPaid: Cents;
  /** null unless both pay off. */
  monthsSaved: number | null;
  interestSaved: Cents | null;
}

/** Baseline = planned payment (minimum if none). Scenario applies the lump sum now, then `monthly`. */
export function whatIfProjection(a: Account, w: WhatIf, asOf: ISODate): WhatIfResult {
  const baseline = projectDebt(a, 'planned', { asOf });
  const lump = Math.max(0, Math.min(w.lumpSum ?? 0, a.balance_snapshot));
  const after: Account = { ...a, balance_snapshot: a.balance_snapshot - lump };
  const scenario = projectDebt(after, w.monthly !== undefined ? { fixed: w.monthly } : 'planned', { asOf });
  const both = !baseline.neverPaysOff && !scenario.neverPaysOff;
  return {
    baseline,
    scenario,
    scenarioTotalPaid: scenario.totalPaid + lump,
    monthsSaved: both ? baseline.months! - scenario.months! : null,
    interestSaved: both ? baseline.totalInterest - scenario.totalInterest : null,
  };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** e.g. "Avalanche saves $412.00 in interest; Snowball clears your first debt 3 months sooner." */
export function strategyTakeaway(c: StrategyComparison): string {
  const { avalanche: a, snowball: s } = c;
  if (!a.ok || !s.ok) return '';
  const saved = s.totalInterest - a.totalInterest;
  const parts: string[] = [];
  if (saved > 0) parts.push(`Avalanche saves ${formatCents(saved)} in interest`);
  else if (saved < 0) parts.push(`Snowball saves ${formatCents(-saved)} in interest`);
  else parts.push('Avalanche and Snowball cost the same interest');
  const fa = a.firstDebtClearedMonth;
  const fs = s.firstDebtClearedMonth;
  if (fa !== null && fs !== null && fa !== fs) {
    parts.push(`${fs < fa ? 'Snowball' : 'Avalanche'} clears your first debt ${plural(Math.abs(fa - fs), 'month')} sooner`);
  }
  const dm = s.months - a.months;
  if (dm !== 0) parts.push(`${dm > 0 ? 'Avalanche' : 'Snowball'} is debt-free ${plural(Math.abs(dm), 'month')} sooner`);
  return parts.join('; ') + '.';
}

/** Name of the debt in `perDebt` that clears first, or null. */
export function firstClearedName(r: PlanResult): string | null {
  if (!r.ok || r.perDebt.length === 0) return null;
  return [...r.perDebt].sort((x, y) => x.payoffMonth - y.payoffMonth)[0]!.name;
}

export interface CurrentTarget {
  account: Account;
  /** This month's payment to the target under the plan (minimum + extra). */
  payment: Cents;
}

/** The debt the chosen strategy sends extra money to this month (Command Center). */
export function currentTarget(accounts: Account[], budget: Cents | undefined, strategy: DebtStrategy, opts: PlanOptions): CurrentTarget | null {
  if (!budget) return null;
  const plan = payoffPlan(accounts, budget, strategy, opts);
  if (!plan.ok) return null;
  const m = plan.timeline[0];
  if (!m?.target) return null;
  const account = accounts.find((a) => a.id === m.target);
  return account ? { account, payment: m.payments[m.target] ?? 0 } : null;
}
