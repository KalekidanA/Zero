// Transactions → account balances — PLAN.md 2 (Transaction + balance sign rule) and 0 (fix #1, #2).
//
// `amount` is signed relative to its ACCOUNT: + raises that account's stored balance. For debts the stored
// balance is the amount OWED, so a card purchase is +, a payment received by the card is −.
// "Value" is the same change seen from net worth: asset balance up = value up; debt balance up = value down.
import { compareDates, isISODate } from '../lib/date';
import { isCents } from '../lib/money';
import { isDebtKind, isLoanKind } from './accounts';
import { plannedPayment } from './debt/projection';
import { minimumPayment, monthlyInterest } from './debt/rates';
import type { Account, AccountKind, Cents, ISODate, Transaction, TransactionType } from './types';

export const TYPE_LABELS: Record<TransactionType, string> = {
  income: 'Income', expense: 'Expense', transfer: 'Transfer', interest_charge: 'Interest charge',
  tax_payment: 'Tax payment', adjustment: 'Adjustment',
};

/** +1 for assets, −1 for debts: multiply a balance change by this to get the net-worth change. */
export const valueSign = (kind: AccountKind): 1 | -1 => (isDebtKind(kind) ? -1 : 1);

export interface BalanceEffect { account_id: string; delta: Cents }

/**
 * How one transaction moves stored balances. A transfer moves value from `account_id` to
 * `transfer_account_id`; when the receiving side is a debt, `interest_portion` is the part of the
 * payment that went to interest (an expense), so the debt only falls by the principal.
 */
export function balanceEffects(t: Transaction, byId: ReadonlyMap<string, Account>): BalanceEffect[] {
  const out: BalanceEffect[] = [{ account_id: t.account_id, delta: t.amount }];
  if (t.type !== 'transfer' || !t.transfer_account_id) return out;
  const src = byId.get(t.account_id);
  const dst = byId.get(t.transfer_account_id);
  if (!src || !dst) return out;
  const moved = -t.amount * valueSign(src.kind); // value that left the source (positive for a normal payment)
  const interest = isDebtKind(dst.kind) ? (t.interest_portion ?? 0) : 0;
  out.push({ account_id: dst.id, delta: (moved - interest) * valueSign(dst.kind) });
  return out;
}

const liveTxns = (txns: readonly Transaction[]) => txns.filter((t) => !t.deleted_at);

/** Snapshot + live transactions dated strictly after snapshot_date and on/before asOf. */
export function currentBalances(accounts: readonly Account[], txns: readonly Transaction[], asOf: ISODate): Map<string, Cents> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const bal = new Map(accounts.map((a) => [a.id, a.balance_snapshot]));
  for (const t of liveTxns(txns)) {
    if (compareDates(t.date, asOf) > 0) continue;
    for (const e of balanceEffects(t, byId)) {
      const a = byId.get(e.account_id);
      if (!a || compareDates(t.date, a.snapshot_date) <= 0) continue;
      bal.set(a.id, bal.get(a.id)! + e.delta);
    }
  }
  return bal;
}

/**
 * Accounts re-based to `asOf`: balance_snapshot = current balance, snapshot_date = asOf.
 * For calculations and display only — never save these records (they would overwrite the real snapshot).
 */
export function withCurrentBalances(accounts: readonly Account[], txns: readonly Transaction[], asOf: ISODate): Account[] {
  const bal = currentBalances(accounts, txns, asOf);
  return accounts.map((a) => ({ ...a, balance_snapshot: bal.get(a.id)!, snapshot_date: asOf }));
}

/**
 * Turn a user-entered amount into the account-signed amount. `magnitude` is what the user typed
 * (positive normally; negative = refund / reversal). Adjustment amounts are taken as already signed.
 */
export function signedAmount(type: TransactionType, kind: AccountKind, magnitude: Cents): Cents {
  const v = valueSign(kind);
  switch (type) {
    case 'income': return magnitude * v; // value in
    case 'adjustment': return magnitude;
    default: return -magnitude * v; // expense, interest, tax, transfer out: value out
  }
}

/** Inverse of signedAmount, for editing. */
export function enteredMagnitude(t: Pick<Transaction, 'type' | 'amount'>, kind: AccountKind): Cents {
  const v = valueSign(kind);
  if (t.type === 'adjustment') return t.amount;
  const m = t.type === 'income' ? t.amount * v : -t.amount * v;
  return m === 0 ? 0 : m;
}

export function newTransaction(p: Pick<Transaction, 'account_id' | 'date' | 'type'> & Partial<Transaction>, now: Date = new Date(), id: string = globalThis.crypto.randomUUID()): Transaction {
  return {
    id, updated_at: now.toISOString(), amount: 0, merchant: '', category: '', is_business: false, is_essential: false, source: 'manual', ...p,
  };
}

export function validateTransaction(t: Transaction, byId: ReadonlyMap<string, Account>): string[] {
  const e: string[] = [];
  const a = byId.get(t.account_id);
  if (!a || a.deleted_at) e.push('Pick an account.');
  if (!isISODate(t.date)) e.push('Date must be a valid date.');
  if (!isCents(t.amount)) e.push('Amount must be a dollar amount.');
  else if (t.amount === 0) e.push('Amount can’t be $0.');
  if (t.type === 'transfer') {
    const d = t.transfer_account_id ? byId.get(t.transfer_account_id) : undefined;
    if (!d || d.deleted_at) e.push('A transfer needs a “to” account.');
    else if (d.id === t.account_id) e.push('Transfer accounts must differ.');
  }
  if (t.interest_portion !== undefined) {
    if (!isCents(t.interest_portion) || t.interest_portion < 0) e.push('Interest portion must be $0 or more.');
    else if (a && isCents(t.amount) && t.interest_portion > Math.abs(t.amount)) e.push('Interest portion can’t exceed the payment.');
  }
  return e;
}

/** Interest share of a payment to `debt` (current balance `balance`) made on `date`. Cards → 0: card interest is its own interest_charge. */
export function suggestInterestPortion(debt: Account, balance: Cents, payment: Cents, date: ISODate): Cents {
  if (!isLoanKind(debt.kind) || balance <= 0 || payment <= 0) return 0;
  return Math.min(payment, monthlyInterest(debt, balance, date, 'monthly'));
}

/** Default amount for "Pay a debt": the planned payment (cards) or P&I + extra principal (loans) if set, else this month's minimum (P&I; escrow separate). `debt` has its current balance. */
export function suggestedDebtPayment(debt: Account, date: ISODate): Cents {
  const bal = debt.balance_snapshot;
  if (bal <= 0) return 0;
  const due = minimumPayment(debt, bal, monthlyInterest(debt, bal, date));
  const planned = plannedPayment(debt);
  return Math.min(planned ?? due, bal + monthlyInterest(debt, bal, date));
}

export interface PayDebtInput {
  from: Account;
  debt: Account;
  date: ISODate;
  /** Total paid to the lender for P&I (positive). */
  payment: Cents;
  interestPortion: Cents;
  /** Mortgage escrow paid with this payment (logged as an essential expense). */
  escrow?: Cents;
}

/** "Pay a debt": a transfer (principal + interest_portion) plus an optional escrow expense. */
export function payDebtTransactions(p: PayDebtInput, now: Date = new Date(), newId: () => string = () => globalThis.crypto.randomUUID()): Transaction[] {
  const out: Transaction[] = [newTransaction({
    account_id: p.from.id, transfer_account_id: p.debt.id, date: p.date, type: 'transfer',
    amount: signedAmount('transfer', p.from.kind, p.payment),
    interest_portion: isLoanKind(p.debt.kind) ? p.interestPortion : undefined,
    merchant: p.debt.name, category: p.debt.kind === 'credit_card' ? 'Card payment' : 'Loan payment',
    is_business: p.from.is_business, is_essential: true,
  }, now, newId())];
  if (p.escrow && p.escrow > 0) {
    out.push(newTransaction({
      account_id: p.from.id, date: p.date, type: 'expense', amount: signedAmount('expense', p.from.kind, p.escrow),
      merchant: p.debt.name, category: 'Housing: escrow', is_business: p.from.is_business, is_essential: true, notes: 'Taxes and insurance (escrow)',
    }, now, newId()));
  }
  return out;
}

export interface TxnFilter {
  search?: string;
  type?: TransactionType | 'all';
  accountId?: string | 'all';
  from?: ISODate;
  to?: ISODate;
}

/** Live transactions matching the filter, newest first. Search covers merchant, category and notes. */
export function filterTransactions(txns: readonly Transaction[], f: TxnFilter): Transaction[] {
  const q = f.search?.trim().toLowerCase() ?? '';
  return liveTxns(txns)
    .filter((t) =>
      (!f.type || f.type === 'all' || t.type === f.type)
      && (!f.accountId || f.accountId === 'all' || t.account_id === f.accountId || t.transfer_account_id === f.accountId)
      && (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to)
      && (!q || `${t.merchant} ${t.category} ${t.notes ?? ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updated_at.localeCompare(a.updated_at)));
}
