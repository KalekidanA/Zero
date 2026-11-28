// Add / edit a transaction (income, expense, transfer, interest, tax payment, adjustment) — PLAN.md 2 sign rule.
// Amounts are typed as positive dollars; the domain turns them into account-signed cents.
import { useMemo, useState } from 'react';
import { isDebtKind, isLoanKind, KIND_LABELS } from '../domain/accounts';
import { enteredMagnitude, signedAmount, suggestInterestPortion, TYPE_LABELS, validateTransaction } from '../domain/ledger';
import type { Account, Transaction, TransactionType } from '../domain/types';
import { isISODate } from '../lib/date';
import { parseDollars } from '../lib/money';
import { centsToInput, dayLabel, money } from './format';
import { btn, btn2, btnDanger, Field, inputCls, Select } from './kit';

const TYPES = (Object.keys(TYPE_LABELS) as TransactionType[]).map((t) => [t, TYPE_LABELS[t]] as const);

export function AccountSelect({ accounts, value, onChange, filter, empty }: {
  accounts: Account[]; value: string; onChange: (id: string) => void; filter?: (a: Account) => boolean; empty?: string;
}) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {accounts.filter(filter ?? (() => true)).map((a) => (
        <option key={a.id} value={a.id}>{a.name} ({KIND_LABELS[a.kind]}{a.is_business ? ', business' : ''})</option>
      ))}
    </select>
  );
}

export function TransactionForm({ initial, accounts, categories, onSave, onCancel, onDelete }: {
  initial: Transaction;
  /** Accounts with current balances. */
  accounts: Account[];
  categories: string[];
  onSave: (t: Transaction) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const [t, setT] = useState<Transaction>(initial);
  const acct = byId.get(t.account_id);
  const [amountText, setAmountText] = useState(acct && initial.amount !== 0 ? centsToInput(enteredMagnitude(initial, acct.kind)) : '');
  const [interestText, setInterestText] = useState(centsToInput(initial.interest_portion));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (p: Partial<Transaction>) => setT((x) => ({ ...x, ...p }));

  const dst = t.transfer_account_id ? byId.get(t.transfer_account_id) : undefined;
  const loanPayment = t.type === 'transfer' && !!dst && isLoanKind(dst.kind);
  const magnitude = parseDollars(amountText);
  const interest = loanPayment && interestText.trim() ? parseDollars(interestText) : undefined;
  const built: Transaction | null = acct && magnitude !== null && interest !== null
    ? {
        ...t,
        amount: signedAmount(t.type, acct.kind, magnitude),
        transfer_account_id: t.type === 'transfer' ? t.transfer_account_id : undefined,
        interest_portion: loanPayment ? interest : undefined,
      }
    : null;
  const errors = built ? validateTransaction(built, byId) : [magnitude === null ? 'Enter an amount.' : interest === null ? 'Interest portion must be a dollar amount.' : 'Pick an account.'];

  const pickAccount = (id: string) => {
    const a = byId.get(id);
    set({ account_id: id, is_business: a?.is_business ?? false });
  };
  const autoInterest = () => {
    if (!dst || magnitude === null) return;
    setInterestText(centsToInput(suggestInterestPortion(dst, dst.balance_snapshot, magnitude, t.date)));
  };
  const amountHint = !acct ? undefined
    : t.type === 'adjustment' ? '+ raises the balance, − lowers it.'
    : t.type === 'expense' ? (isDebtKind(acct.kind) ? 'Charged to this card/loan. A negative amount is a refund.' : 'Paid from this account. A negative amount is a refund.')
    : t.type === 'transfer' ? 'Amount leaving the “from” account.'
    : undefined;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Type"><Select value={t.type} onChange={(v) => set({ type: v })} options={TYPES} /></Field>
        <Field label="Date"><input className={inputCls} type="date" value={t.date} onChange={(e) => set({ date: e.target.value })} /></Field>
      </div>
      <Field label={t.type === 'transfer' ? 'From account' : 'Account'}>
        <AccountSelect accounts={accounts} value={t.account_id} onChange={pickAccount} empty="Choose…" />
      </Field>
      {t.type === 'transfer' && (
        <Field label="To account" hint="Card and loan payments are transfers, not expenses. Only interest is an expense.">
          <AccountSelect accounts={accounts} value={t.transfer_account_id ?? ''} onChange={(id) => set({ transfer_account_id: id || undefined })} filter={(a) => a.id !== t.account_id} empty="Choose…" />
        </Field>
      )}
      <Field label="Amount ($)" hint={amountHint}>
        <input className={inputCls} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.00" />
      </Field>
      {loanPayment && (
        <Field label="Interest portion ($)" hint={`Interest counts as an expense; the rest lowers the ${dst!.name} balance (${money(dst!.balance_snapshot)}).`}>
          <div className="flex gap-2">
            <input className={inputCls} inputMode="decimal" value={interestText} onChange={(e) => setInterestText(e.target.value)} placeholder="0.00" />
            <button type="button" className={btn2} onClick={autoInterest} disabled={magnitude === null}>Auto</button>
          </div>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Merchant / description"><input className={inputCls} value={t.merchant} onChange={(e) => set({ merchant: e.target.value })} /></Field>
        <Field label="Category">
          <input className={inputCls} list="zero-categories" value={t.category} onChange={(e) => set({ category: e.target.value })} />
          <datalist id="zero-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-1"><input type="checkbox" checked={t.is_business} onChange={(e) => set({ is_business: e.target.checked })} /> Business</label>
        {(t.type === 'expense' || t.type === 'transfer') && (
          <label className="flex items-center gap-1"><input type="checkbox" checked={t.is_essential} onChange={(e) => set({ is_essential: e.target.checked })} /> Essential (needs, not wants)</label>
        )}
      </div>
      <Field label="Notes"><input className={inputCls} value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></Field>
      {[acct, dst].filter((a): a is Account => !!a && isISODate(t.date) && t.date <= a.snapshot_date).map((a) => (
        <p key={a.id} className="text-xs text-amber-700">Dated on or before {a.name}’s balance date ({dayLabel(a.snapshot_date)}), so it’s treated as already included and won’t change that balance. It still counts in cash flow.</p>
      ))}
      {errors.length > 0 && amountText.trim() !== '' && <ul className="text-xs text-red-700">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={errors.length > 0} onClick={() => built && onSave(built)}>Save</button>
        <button className={btn2} onClick={onCancel}>Cancel</button>
        {onDelete && (!confirmDelete
          ? <button className="ml-auto text-xs text-red-700 underline" onClick={() => setConfirmDelete(true)}>Delete</button>
          : <button className={`${btnDanger} ml-auto`} onClick={onDelete}>Really delete</button>)}
      </div>
    </div>
  );
}
