// Budget → "Available for debt repayment" — UPDATE_01 F2. Pure; amounts are positive cents.
import { roundHalfEven } from '../lib/money';
import type { CashFlowStatement } from './cashflow';
import { KIND_LABELS } from './accounts';
import { debtOrder } from './debt/order';
import { periodContaining } from './periods';
import { monthlyToPeriod, type PeriodStatement, type StatementRow } from './statement';
import { annualReserve } from './tax/engine';
import type { Account, BudgetFrequency, Profile, Cents, DebtStrategy, ISODate, RecurringItem, StatementPeriod } from './types';

/** Exact monthly factor as numerator / denominator. */
const FACTORS: Record<BudgetFrequency, readonly [number, number]> = {
  weekly: [52, 12], biweekly: [26, 12], semimonthly: [2, 1], monthly: [1, 1], quarterly: [1, 3], annual: [1, 12],
};

/** Per-occurrence amount → monthly equivalent (rounded half-even to cents once, at the end). */
export function toMonthly(amount: Cents, frequency: BudgetFrequency): Cents {
  const [num, den] = FACTORS[frequency];
  return roundHalfEven((amount * num) / den);
}

/** Monthly cents → the user's statement period (bi-weekly = ×12/26; annual = ×12). */
export const toPeriod = (monthly: Cents, period: StatementPeriod): Cents => monthlyToPeriod(monthly, period);

const isLive = (i: RecurringItem) => !i.deleted_at && i.active;
export const activeItems = (items: readonly RecurringItem[]) => items.filter(isLive);

export interface BudgetTotals {
  income: Cents;
  /** Of income: 1099 / business income (the part the tax set-aside applies to). */
  businessIncome: Cents;
  essential: Cents;
  discretionary: Cents;
  business: Cents;
}

/** Monthly totals of active items (each item rounded to monthly cents first). */
export function budgetTotals(items: readonly RecurringItem[]): BudgetTotals {
  const t: BudgetTotals = { income: 0, businessIncome: 0, essential: 0, discretionary: 0, business: 0 };
  for (const i of activeItems(items)) {
    const m = toMonthly(i.amount, i.frequency);
    if (i.kind === 'income') { t.income += m; if (i.is_business) t.businessIncome += m; }
    else if (i.is_business) t.business += m;
    else if (i.is_essential) t.essential += m;
    else t.discretionary += m;
  }
  return t;
}

/** Monthly tax set-aside on budgeted 1099 / business income at the tax vault's reserve rate. */
export function budgetTaxSetAside(items: readonly RecurringItem[], reserveRate: number): Cents {
  return roundHalfEven(budgetTotals(items).businessIncome * reserveRate);
}

/**
 * Monthly tax set-aside for the budget: the tax engine's reserve on the budget's annualized 1099/business income
 * (on top of budgeted W-2/other income), × the monthly business income. 0 when there is no business income.
 */
export function budgetTaxReserveMonthly(items: readonly RecurringItem[], profile: Pick<Profile, 'filing_status' | 'tax_year' | 'state_code' | 'state_flat_rate_override'>):
  { amount: Cents; missing?: string } {
  const t = budgetTotals(items);
  if (t.businessIncome <= 0) return { amount: 0 };
  const res = annualReserve(t.businessIncome * 12, (t.income - t.businessIncome) * 12, profile.filing_status, profile.tax_year,
    { stateCode: profile.state_code, flatRate: profile.state_flat_rate_override });
  if (!res.ok) return { amount: 0, missing: res.message };
  return { amount: budgetTaxSetAside(items, res.r.rate) };
}

export interface DebtCapacity extends BudgetTotals {
  hasBudget: boolean;
  taxSetAside: Cents;
  /** essential + discretionary + business. */
  living: Cents;
  /** income − tax set-aside − living. May be negative. */
  available: Cents;
  /** Sum of minimum payments on all debts (mortgage included). */
  minimums: Cents;
  /** Of `minimums`, the mortgage part. */
  mortgageMinimums: Cents;
  /** available − minimums, when positive: goes to the focus debt. */
  extra: Cents;
  /** minimums − available, when positive. */
  shortfall: Cents;
  /** #1 in the chosen payoff order. */
  focus: { id: string; name: string } | null;
}

export interface DebtCapacityOptions { asOf: ISODate; strategy?: DebtStrategy; customOrder?: string[] }

/**
 * Monthly: Income − tax set-aside − living expenses = AVAILABLE FOR DEBT REPAYMENT;
 * − minimum payments = EXTRA toward the focus debt. Pass accounts re-based to current balances.
 */
export function debtCapacity(items: readonly RecurringItem[], accounts: readonly Account[], taxReserveMonthly: Cents, opts: DebtCapacityOptions): DebtCapacity {
  const t = budgetTotals(items);
  const living = t.essential + t.discretionary + t.business;
  const available = t.income - taxReserveMonthly - living;
  const order = debtOrder(accounts, opts.strategy ?? 'avalanche', { asOf: opts.asOf, customOrder: opts.customOrder });
  const minimums = order.reduce((s, d) => s + d.minimum, 0);
  const mortgageMinimums = order.filter((d) => d.account.kind === 'mortgage').reduce((s, d) => s + d.minimum, 0);
  return {
    ...t, hasBudget: activeItems(items).length > 0, taxSetAside: taxReserveMonthly, living, available, minimums, mortgageMinimums,
    extra: Math.max(0, available - minimums), shortfall: Math.max(0, minimums - available),
    focus: order[0] ? { id: order[0].id, name: order[0].name } : null,
  };
}

/** Monthly budget for the Debt tab's payoff plan: Available, less the mortgage minimum when the plan leaves the mortgage out. */
export function planBudget(cap: Pick<DebtCapacity, 'available' | 'mortgageMinimums'>, includeMortgage: boolean): Cents {
  return includeMortgage ? cap.available : cap.available - cap.mortgageMinimums;
}

const DEBT_WORDS = /car payment|auto loan|car loan|credit card|card payment|mortgage|student loan|loan payment|\bheloc\b/i;
/** True when an expense name looks like a debt payment (those come from the Debt tab automatically). */
export const looksLikeDebtPayment = (name: string) => DEBT_WORDS.test(name);
export const DEBT_PAYMENT_HINT = 'Debt payments are added automatically from your Debt tab';

export interface BudgetStatementOptions { biweeklyAnchor?: ISODate; taxSetAsideMonthly?: Cents; strategy?: DebtStrategy }

/** Today's statement from the budget (planned cash flow) for the current period; debt rows come from accounts. */
export function budgetStatement(items: readonly RecurringItem[], accounts: readonly Account[], period: StatementPeriod, today: ISODate, opts: BudgetStatementOptions = {}): PeriodStatement {
  const range = periodContaining(period, today, opts.biweeklyAnchor);
  const t = budgetTotals(items);
  const income: StatementRow[] = activeItems(items).filter((i) => i.kind === 'income')
    .map((i) => ({ key: `income:${i.id}`, label: i.name, amount: toPeriod(toMonthly(i.amount, i.frequency), period) }));
  const debtRows: StatementRow[] = debtOrder(accounts, opts.strategy ?? 'avalanche', { asOf: today }).map((d) => ({
    key: `debt:${d.id}`, accountId: d.id, label: `${d.name || KIND_LABELS[d.account.kind]} payment`, amount: toPeriod(d.payment, period),
  }));
  const expenses: StatementRow[] = [
    { key: 'taxes', label: 'Taxes (set-aside)', amount: toPeriod(opts.taxSetAsideMonthly ?? 0, period) },
    ...debtRows,
    { key: 'essential', label: 'Essential living expenses', amount: toPeriod(t.essential, period) },
    { key: 'discretionary', label: 'Discretionary', amount: toPeriod(t.discretionary, period) },
    { key: 'business', label: 'Business operating', amount: toPeriod(t.business, period) },
  ];
  const totalIncome = income.reduce((s, r) => s + r.amount, 0);
  const totalExpenses = expenses.reduce((s, r) => s + r.amount, 0);
  return { range, income, totalIncome, expenses, totalExpenses, netCashFlow: totalIncome - totalExpenses };
}

export interface PlannedVsActual { plannedIncome: Cents; actualIncome: Cents; plannedExpenses: Cents; actualExpenses: Cents; incomeDiff: Cents; expenseDiff: Cents }

/**
 * Money tab: budget vs transactions for one period. Expenses on both sides = tax set-aside + living costs
 * (debt payments and interest excluded, since the budget leaves them to the Debt tab). Diffs are actual − planned.
 */
export function plannedVsActual(cap: Pick<DebtCapacity, 'income' | 'taxSetAside' | 'living'>, cf: CashFlowStatement, period: StatementPeriod): PlannedVsActual {
  const plannedIncome = toPeriod(cap.income, period);
  const plannedExpenses = toPeriod(cap.taxSetAside + cap.living, period);
  const actualIncome = cf.grossIncome;
  const actualExpenses = cf.taxSetAside + (cf.essential - cf.essentialInterest) + cf.discretionary + (cf.business - cf.businessInterest);
  return { plannedIncome, actualIncome, plannedExpenses, actualExpenses, incomeDiff: actualIncome - plannedIncome, expenseDiff: actualExpenses - plannedExpenses };
}
