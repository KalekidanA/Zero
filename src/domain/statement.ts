// Today's monthly statement — UPDATE_01 B2: income by source, expenses with one row per debt payment, net cash flow.
import { roundHalfEven } from '../lib/money';
import { cashFlowStatement } from './cashflow';
import { debtOrder } from './debt/order';
import { periodContaining, inRange, type DateRange } from './periods';
import type { Account, Cents, DebtStrategy, ISODate, StatementPeriod, Transaction } from './types';
import { KIND_LABELS } from './accounts';
import { valueSign } from './ledger';

export type IncomeSource = 'w2' | 'gig' | 'business' | 'other';
export const INCOME_SOURCE_LABELS: Record<IncomeSource, string> = {
  w2: 'W-2 salary', gig: '1099 / rideshare', business: 'Business income', other: 'Other income',
};

export interface StatementRow { key: string; label: string; amount: Cents; accountId?: string }

export interface PeriodStatement {
  range: DateRange;
  income: StatementRow[];
  totalIncome: Cents;
  expenses: StatementRow[];
  totalExpenses: Cents;
  netCashFlow: Cents;
}

export interface PeriodStatementOptions {
  biweeklyAnchor?: ISODate;
  /** Estimated tax set-aside for the period (from the tax engine). */
  taxSetAside?: Cents;
  /** Order of the debt payment rows (default avalanche). */
  strategy?: DebtStrategy;
}

const W2_RE = /salary|payroll|paycheck|wage|w-?2/i;
const GIG_RE = /rideshare|uber|lyft|doordash|instacart|gig|1099|contract|freelance/i;

/** Which statement line an income transaction belongs on. */
export function incomeSource(t: Transaction, account: Account | undefined): IncomeSource {
  const text = `${t.category} ${t.merchant}`;
  if (t.is_business) return GIG_RE.test(text) || !account?.is_business ? 'gig' : 'business';
  return W2_RE.test(text) ? 'w2' : 'other';
}

/** A monthly amount scaled to the statement period (bi-weekly = 12/26 of a month). */
export function monthlyToPeriod(monthly: Cents, period: StatementPeriod): Cents {
  if (period === 'monthly') return monthly;
  if (period === 'annual') return monthly * 12;
  return roundHalfEven((monthly * 12) / 26);
}

/**
 * Income rows are actuals in the period. Expense rows: tax set-aside; one row per debt with its planned
 * payment (else the minimum), scaled to the period; then actual essential living (minus interest, which the
 * debt rows already cover), discretionary, and business operating (minus business interest).
 * Pass accounts re-based to current balances.
 */
export function periodStatement(txns: readonly Transaction[], accounts: readonly Account[], period: StatementPeriod, today: ISODate, opts: PeriodStatementOptions = {}): PeriodStatement {
  const range = periodContaining(period, today, opts.biweeklyAnchor);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const cf = cashFlowStatement(txns, accounts, range);

  const bySource: Record<IncomeSource, Cents> = { w2: 0, gig: 0, business: 0, other: 0 };
  for (const t of txns) {
    if (t.deleted_at || t.type !== 'income' || !inRange(t.date, range)) continue;
    const a = byId.get(t.account_id);
    if (!a) continue;
    bySource[incomeSource(t, a)] += t.amount * valueSign(a.kind);
  }
  const income: StatementRow[] = (Object.keys(bySource) as IncomeSource[])
    .filter((k) => bySource[k] !== 0)
    .map((k) => ({ key: `income:${k}`, label: INCOME_SOURCE_LABELS[k], amount: bySource[k] }));
  const totalIncome = income.reduce((s, r) => s + r.amount, 0);

  const debtRows: StatementRow[] = debtOrder(accounts, opts.strategy ?? 'avalanche', { asOf: today }).map((d) => ({
    key: `debt:${d.id}`, accountId: d.id, label: `${d.name || KIND_LABELS[d.account.kind]} payment`, amount: monthlyToPeriod(d.payment, period),
  }));
  const expenses: StatementRow[] = [
    { key: 'taxes', label: 'Taxes (set-aside)', amount: opts.taxSetAside ?? 0 },
    ...debtRows,
    { key: 'essential', label: 'Essential living expenses', amount: cf.essential - cf.essentialInterest },
    { key: 'discretionary', label: 'Discretionary', amount: cf.discretionary },
    { key: 'business', label: 'Business operating', amount: cf.business - cf.businessInterest },
  ];
  const totalExpenses = expenses.reduce((s, r) => s + r.amount, 0);
  return { range, income, totalIncome, expenses, totalExpenses, netCashFlow: totalIncome - totalExpenses };
}
