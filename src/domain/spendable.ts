// Spendable cash — PLAN.md 4: personal liquid cash − unpaid tax reserve − buffer (starter buffer, or the full
// emergency fund from stage 3 on) − personal minimums due by month end that haven't been paid yet.
// Pass accounts re-based to current balances (ledger.withCurrentBalances).
import { makeISODate, parseISODate } from '../lib/date';
import { isDebtKind } from './accounts';
import { minimumPayment, monthlyInterest } from './debt/rates';
import { valueSign } from './ledger';
import { personalLiquidCash } from './networth';
import { periodContaining } from './periods';
import type { Account, Cents, ISODate, Transaction, WealthConfig, WealthStage } from './types';

export interface DueItem { account: Account; dueDate: ISODate; minimum: Cents; paid: Cents; remaining: Cents }

export interface Spendable {
  liquidCash: Cents;
  taxReserve: Cents;
  buffer: Cents;
  bufferKind: 'starter' | 'emergency';
  minimumsDue: Cents;
  due: DueItem[];
  /** May be negative: you're short by that much. */
  spendable: Cents;
}

/**
 * Personal debts with a payment due from asOf to month end and what's still unpaid. A debt with no due_day
 * is treated as due at month end. Paid = transfers into the debt this month (gross, interest included);
 * once that covers the P&I minimum, escrow is treated as paid too.
 */
export function unpaidMinimums(accounts: readonly Account[], txns: readonly Transaction[], asOf: ISODate): DueItem[] {
  const month = periodContaining('monthly', asOf);
  const { y, m, d } = parseISODate(asOf);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out: DueItem[] = [];
  for (const a of accounts) {
    if (a.deleted_at || a.is_business || !isDebtKind(a.kind) || a.balance_snapshot <= 0) continue;
    const dueDate = a.due_day ? makeISODate(y, m, a.due_day) : month.end;
    if (a.due_day && a.due_day < d) continue; // this month's due date has passed
    const minPI = minimumPayment(a, a.balance_snapshot, monthlyInterest(a, a.balance_snapshot, asOf));
    const minimum = minPI + (a.escrow_monthly ?? 0);
    let paid = 0;
    for (const t of txns) {
      if (t.deleted_at || t.type !== 'transfer' || t.transfer_account_id !== a.id || t.date < month.start || t.date > asOf) continue;
      const src = byId.get(t.account_id);
      if (src) paid += -t.amount * valueSign(src.kind);
    }
    const remaining = paid >= minPI ? 0 : Math.max(0, minimum - paid);
    out.push({ account: a, dueDate, minimum, paid, remaining });
  }
  return out;
}

export interface SpendableInput {
  accounts: readonly Account[];
  txns: readonly Transaction[];
  asOf: ISODate;
  wealth: WealthConfig;
  stage: WealthStage;
  essentialMonthly: Cents;
  /** Unpaid estimated-tax reserve (tax vault, Phase 4). */
  unpaidTaxReserve?: Cents;
}

export function spendableCash(inp: SpendableInput): Spendable {
  const liquidCash = personalLiquidCash(inp.accounts);
  const emergency = inp.stage >= 3;
  const buffer = emergency ? inp.essentialMonthly * inp.wealth.emergency_fund_months : inp.wealth.starter_buffer_target;
  const due = unpaidMinimums(inp.accounts, inp.txns, inp.asOf);
  const minimumsDue = due.reduce((s, x) => s + x.remaining, 0);
  const taxReserve = Math.max(0, inp.unpaidTaxReserve ?? 0);
  return {
    liquidCash, taxReserve, buffer, bufferKind: emergency ? 'emergency' : 'starter', minimumsDue, due,
    spendable: liquidCash - taxReserve - buffer - minimumsDue,
  };
}
