// Multi-debt payoff plans — PLAN.md 3.2 (payoffPlan, compareStrategies).
import { addMonths } from '../../lib/date';
import type { Account, Cents, DebtStrategy, ISODate } from '../types';
import { DEBT_KINDS } from '../types';
import { aprInEffect, isPromoActive, minimumPayment, monthlyInterest, type RateMode } from './rates';

export interface PlanOptions {
  /** Month 1 is the month containing asOf. */
  asOf: ISODate;
  /** For 'custom': debt ids in payoff order (others follow, by custom_priority). */
  customOrder?: string[];
  /** Mortgages are excluded unless this is true. */
  includeMortgage?: boolean;
  /** Override interest mode for every debt (default: daily for cards, monthly for loans). */
  rateMode?: RateMode;
}

export interface PlanMonth {
  n: number;
  date: ISODate;
  /** Debt receiving the leftover budget this month (null in minimums-only). */
  target: string | null;
  payments: Record<string, Cents>;
  interest: Record<string, Cents>;
  /** After this month's payment. */
  balances: Record<string, Cents>;
  totalPayment: Cents;
  totalInterest: Cents;
  totalBalance: Cents;
}

export interface PlanDebtResult {
  id: string;
  name: string;
  payoffMonth: number;
  payoffDate: ISODate;
  totalInterest: Cents;
}

export interface PlanSuccess {
  ok: true;
  months: number;
  debtFreeDate: ISODate;
  totalInterest: Cents;
  totalPaid: Cents;
  /** Month the first debt reaches $0 (null when there are no debts). */
  firstDebtClearedMonth: number | null;
  perDebt: PlanDebtResult[];
  timeline: PlanMonth[];
}

export type PlanError =
  | { ok: false; reason: 'budget_short'; shortBy: Cents; month: number }
  | { ok: false; reason: 'never_pays_off' };

export type PlanResult = PlanSuccess | PlanError;

export const MAX_PLAN_MONTHS = 600;

/** Debts a plan considers: live debt accounts with a balance (mortgage only if opted in). */
export function planDebts(accounts: Account[], includeMortgage = false): Account[] {
  return accounts.filter(
    (a) => !a.deleted_at && DEBT_KINDS.includes(a.kind) && a.balance_snapshot > 0 && (includeMortgage || a.kind !== 'mortgage'),
  );
}

type Order = DebtStrategy | 'minimums';

function sorter(order: Order, date: ISODate, bal: Map<string, Cents>, customOrder?: string[]) {
  const byId = (a: Account, b: Account) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (order === 'avalanche') {
    return (a: Account, b: Account) =>
      aprInEffect(b, date) - aprInEffect(a, date) || bal.get(a.id)! - bal.get(b.id)! || byId(a, b);
  }
  if (order === 'snowball') {
    return (a: Account, b: Account) =>
      bal.get(a.id)! - bal.get(b.id)! || aprInEffect(b, date) - aprInEffect(a, date) || byId(a, b);
  }
  const idx = (x: Account) => {
    const i = customOrder?.indexOf(x.id) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const pri = (x: Account) => x.custom_priority ?? Number.MAX_SAFE_INTEGER;
  return (a: Account, b: Account) => idx(a) - idx(b) || pri(a) - pri(b) || byId(a, b);
}

/** Debts in the order a strategy targets them this month (same rule payoffPlan uses for month 1). */
export function strategyOrder(debts: readonly Account[], strategy: DebtStrategy, date: ISODate, customOrder?: string[]): Account[] {
  const bal = new Map(debts.map((d) => [d.id, d.balance_snapshot]));
  return [...debts].sort(sorter(strategy, date, bal, customOrder));
}

function simulate(accounts: Account[], budget: Cents | 'minimums', order: Order, opts: PlanOptions): PlanResult {
  const debts = planDebts(accounts, opts.includeMortgage);
  const bal = new Map(debts.map((d) => [d.id, d.balance_snapshot]));
  const interestById = new Map(debts.map((d) => [d.id, 0]));
  const payoffMonth = new Map<string, number>();
  const timeline: PlanMonth[] = [];
  let totalInterest = 0;
  let totalPaid = 0;
  const totalBal = () => [...bal.values()].reduce((s, b) => s + b, 0);

  for (let n = 1; totalBal() > 0; n++) {
    if (n > MAX_PLAN_MONTHS) return { ok: false, reason: 'never_pays_off' };
    const date = addMonths(opts.asOf, n - 1);
    const active = debts.filter((d) => bal.get(d.id)! > 0);
    const interest = new Map<string, Cents>();
    const pay = new Map<string, Cents>();
    let sumMin = 0;
    for (const d of active) {
      const b = bal.get(d.id)!;
      const i = monthlyInterest(d, b, date, opts.rateMode);
      const m = minimumPayment(d, b, i);
      interest.set(d.id, i);
      pay.set(d.id, m);
      sumMin += m;
    }
    if (budget !== 'minimums' && sumMin > budget) return { ok: false, reason: 'budget_short', shortBy: sumMin - budget, month: n };

    let leftover = budget === 'minimums' ? 0 : budget - sumMin;
    const targets = order === 'minimums' ? [] : [...active].sort(sorter(order, date, bal, opts.customOrder));
    for (const d of targets) {
      if (leftover <= 0) break;
      const room = bal.get(d.id)! + interest.get(d.id)! - pay.get(d.id)!;
      const add = Math.min(room, leftover);
      pay.set(d.id, pay.get(d.id)! + add);
      leftover -= add;
    }

    const month: PlanMonth = {
      n, date, target: targets[0]?.id ?? null,
      payments: {}, interest: {}, balances: {}, totalPayment: 0, totalInterest: 0, totalBalance: 0,
    };
    for (const d of debts) {
      const i = interest.get(d.id) ?? 0;
      const p = pay.get(d.id) ?? 0;
      const nb = bal.get(d.id)! + i - p;
      bal.set(d.id, nb);
      interestById.set(d.id, interestById.get(d.id)! + i);
      if (nb === 0 && !payoffMonth.has(d.id)) payoffMonth.set(d.id, n);
      month.payments[d.id] = p;
      month.interest[d.id] = i;
      month.balances[d.id] = nb;
      month.totalPayment += p;
      month.totalInterest += i;
      month.totalBalance += nb;
    }
    totalInterest += month.totalInterest;
    totalPaid += month.totalPayment;
    timeline.push(month);

    // No progress over a full year at regular APRs → it never will.
    if (n > 12 && !debts.some((d) => isPromoActive(d, date) || isPromoActive(d, addMonths(date, -12)))) {
      if (month.totalBalance >= timeline[n - 13]!.totalBalance) return { ok: false, reason: 'never_pays_off' };
    }
  }

  const months = timeline.length;
  const firsts = [...payoffMonth.values()];
  return {
    ok: true,
    months,
    debtFreeDate: addMonths(opts.asOf, Math.max(0, months - 1)),
    totalInterest,
    totalPaid,
    firstDebtClearedMonth: firsts.length ? Math.min(...firsts) : null,
    perDebt: debts.map((d) => ({
      id: d.id,
      name: d.name,
      payoffMonth: payoffMonth.get(d.id)!,
      payoffDate: addMonths(opts.asOf, payoffMonth.get(d.id)! - 1),
      totalInterest: interestById.get(d.id)!,
    })),
    timeline,
  };
}

/**
 * Each month: accrue interest on all → pay minimums on all → leftover budget to targets in strategy
 * order (spilling to the next if the target clears). Freed minimums roll over because the budget is fixed.
 */
export function payoffPlan(debts: Account[], monthlyBudget: Cents, strategy: DebtStrategy, opts: PlanOptions): PlanResult {
  return simulate(debts, monthlyBudget, strategy, opts);
}

/** Pay only each debt's minimum every month (no rollover). */
export function minimumsOnlyPlan(debts: Account[], opts: PlanOptions): PlanResult {
  return simulate(debts, 'minimums', 'minimums', opts);
}

/** Sum of this month's minimums for the debts a plan would include. */
export function firstMonthMinimums(debts: Account[], opts: PlanOptions): Cents {
  return planDebts(debts, opts.includeMortgage).reduce((s, d) => {
    const i = monthlyInterest(d, d.balance_snapshot, opts.asOf, opts.rateMode);
    return s + minimumPayment(d, d.balance_snapshot, i);
  }, 0);
}

export interface StrategyComparison {
  avalanche: PlanResult;
  snowball: PlanResult;
  minimumsOnly: PlanResult;
  /** snowball − avalanche total interest; null unless both succeed. */
  interestSavedVsSnowball: Cents | null;
  firstDebtClearedMonths: { avalanche: number | null; snowball: number | null };
}

export function compareStrategies(debts: Account[], budget: Cents, opts: PlanOptions): StrategyComparison {
  const avalanche = payoffPlan(debts, budget, 'avalanche', opts);
  const snowball = payoffPlan(debts, budget, 'snowball', opts);
  return {
    avalanche,
    snowball,
    minimumsOnly: minimumsOnlyPlan(debts, opts),
    interestSavedVsSnowball: avalanche.ok && snowball.ok ? snowball.totalInterest - avalanche.totalInterest : null,
    firstDebtClearedMonths: {
      avalanche: avalanche.ok ? avalanche.firstDebtClearedMonth : null,
      snowball: snowball.ok ? snowball.firstDebtClearedMonth : null,
    },
  };
}
