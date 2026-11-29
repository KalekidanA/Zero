// Budget — UPDATE_01 F3: recurring income and bills. Lives in Settings; Today links here.
import { useState } from 'react';
import { actions } from '../app';
import { softDelete, upsertRecord } from '../domain/accounts';
import { DEBT_PAYMENT_HINT, looksLikeDebtPayment, toMonthly } from '../domain/budget';
import type { BudgetFrequency, RecurringItem } from '../domain/types';
import { isISODate, today } from '../lib/date';
import { parseDollars } from '../lib/money';
import { useBudget } from './derived';
import { centsToInput, money } from './format';
import { Affix, affixInputCls, btn, btn2, btnDanger, Card, Field, formGrid, inputCls, Select } from './kit';
import { Money } from './Money';

export const FREQUENCIES = [
  ['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['semimonthly', 'Twice a month'],
  ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['annual', 'Yearly'],
] as const satisfies readonly (readonly [BudgetFrequency, string])[];
const FREQ_LABEL = Object.fromEntries(FREQUENCIES) as Record<BudgetFrequency, string>;

const PRESETS: readonly { name: string; category: string; is_essential: boolean }[] = [
  { name: 'Rent/Housing', category: 'Housing', is_essential: true },
  { name: 'Utilities', category: 'Utilities', is_essential: true },
  { name: 'Groceries', category: 'Groceries', is_essential: true },
  { name: 'Gas/Fuel', category: 'Fuel', is_essential: true },
  { name: 'Insurance', category: 'Insurance', is_essential: true },
  { name: 'Phone', category: 'Phone', is_essential: true },
  { name: 'Subscriptions', category: 'Subscriptions', is_essential: false },
  { name: 'Other', category: 'Other', is_essential: false },
];

function newItem(kind: RecurringItem['kind'], p: Partial<RecurringItem> = {}): RecurringItem {
  return {
    id: globalThis.crypto.randomUUID(), updated_at: new Date().toISOString(), name: '', kind, amount: 0,
    frequency: kind === 'income' ? 'biweekly' : 'monthly', anchor_date: today(), category: '',
    is_essential: false, is_business: false, active: true, ...p,
  };
}

const save = (i: RecurringItem) => actions.update((d) => ({ ...d, budget: upsertRecord(d.budget, i) }));
const remove = (id: string) => actions.update((d) => ({ ...d, budget: softDelete(d.budget, id) }));

export function BudgetSection() {
  const { items, capacity: c } = useBudget();
  const [editing, setEditing] = useState<RecurringItem | null>(null);
  if (editing) return <Card><ItemForm initial={editing} isNew={!items.some((i) => i.id === editing.id)} onDone={() => setEditing(null)} /></Card>;
  const list = (kind: RecurringItem['kind']) => items.filter((i) => i.kind === kind);
  return (
    <Card>
      <h2 className="font-medium">Budget</h2>
      <p className="mb-3 text-xs text-gray-600">Your regular income and bills. Debt payments are added automatically from your Debt tab.</p>
      <ItemList title="Income" kind="cash" items={list('income')} onEdit={setEditing} />
      <button className={`${btn2} mt-2 w-full`} onClick={() => setEditing(newItem('income', { name: 'Paycheck', category: 'Salary' }))}>+ Add income</button>
      <div className="mt-4" />
      <ItemList title="Expenses" kind="debt" items={list('expense')} onEdit={setEditing} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p.name} className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm" onClick={() => setEditing(newItem('expense', p.name === 'Other' ? { category: 'Other' } : p))}>+ {p.name}</button>
        ))}
      </div>
      {c.hasBudget && (
        <div className="mt-4 space-y-0.5 rounded-md bg-gray-50 p-3 text-sm">
          <Row label="Income / month" value={<Money value={c.income} kind="cash" />} />
          {c.taxSetAside > 0 && <Row label="− Tax set-aside" value={<Money value={c.taxSetAside} kind="debt" />} />}
          <Row label="− Living expenses" value={<Money value={c.living} kind="debt" />} />
          <Row label={<strong>Available for debt repayment</strong>} value={<Money value={c.available} kind="auto" className="font-semibold" />} />
        </div>
      )}
    </Card>
  );
}

const Row = ({ label, value }: { label: React.ReactNode; value: React.ReactNode }) => (
  <div className="flex justify-between gap-2"><span>{label}</span>{value}</div>
);

function ItemList({ title, kind, items, onEdit }: { title: string; kind: 'cash' | 'debt'; items: RecurringItem[]; onEdit: (i: RecurringItem) => void }) {
  return (
    <>
      <h3 className={`text-xs font-semibold uppercase tracking-wide ${kind === 'cash' ? 'text-emerald-700' : 'text-rose-700'}`}>{title}</h3>
      {items.length === 0 && <p className="py-1 text-sm text-gray-500">None yet.</p>}
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id}>
            <button className="flex w-full items-start justify-between gap-2 py-2 text-left" onClick={() => onEdit(i)}>
              <span className="min-w-0">
                <span className={`block truncate text-sm ${i.active ? '' : 'text-gray-400 line-through'}`}>{i.name}</span>
                <span className="block text-xs text-gray-500">{FREQ_LABEL[i.frequency]}{i.is_business ? ' · business' : i.kind === 'expense' ? (i.is_essential ? ' · essential' : ' · discretionary') : ''}{i.active ? '' : ' · paused'}</span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <Money value={i.amount} kind={kind} />
                <span className="block text-xs text-gray-500">{money(toMonthly(i.amount, i.frequency))}/mo</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function ItemForm({ initial, isNew, onDone }: { initial: RecurringItem; isNew: boolean; onDone: () => void }) {
  const [f, setF] = useState({ ...initial, amountText: initial.amount ? centsToInput(initial.amount) : '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const amount = parseDollars(f.amountText);
  const errors = [
    !f.name.trim() && 'Name is required.',
    (amount === null || amount <= 0) && 'Amount must be more than $0.',
    !isISODate(f.anchor_date) && 'Pick a real date.',
  ].filter(Boolean) as string[];
  const expense = f.kind === 'expense';
  const submit = () => {
    if (errors.length) return;
    const { amountText: _unused, ...rest } = f;
    save({ ...rest, name: f.name.trim(), category: f.category.trim(), amount: amount!, is_essential: expense && !f.is_business && f.is_essential });
    onDone();
  };
  return (
    <div className="space-y-3">
      <h2 className="font-medium">{isNew ? 'Add' : 'Edit'} {expense ? 'expense' : 'income'}</h2>
      <div className={formGrid}>
        <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus={isNew} /></Field>
        <Field label="Amount each time"><Affix prefix="$"><input className={affixInputCls} inputMode="decimal" value={f.amountText} onChange={(e) => set('amountText', e.target.value)} /></Affix></Field>
        <Field label="How often"><Select value={f.frequency} onChange={(v) => set('frequency', v)} options={FREQUENCIES} /></Field>
        <Field label={expense ? 'A real due date' : 'A real payday'} hint="Any past or upcoming date it happens on."><input className={inputCls} type="date" value={f.anchor_date} onChange={(e) => set('anchor_date', e.target.value)} /></Field>
        <Field label="Category"><input className={inputCls} value={f.category} onChange={(e) => set('category', e.target.value)} /></Field>
      </div>
      {expense && looksLikeDebtPayment(f.name) && <p role="note" className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">{DEBT_PAYMENT_HINT}, so don’t add it here; it would be counted twice.</p>}
      {amount !== null && amount > 0 && <p className="text-xs text-gray-500">≈ {money(toMonthly(amount, f.frequency))} a month</p>}
      <div className="space-y-1.5 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_business} onChange={(e) => set('is_business', e.target.checked)} /> {expense ? 'Business expense' : '1099 / business income (tax set-aside applies)'}</label>
        {expense && !f.is_business && <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_essential} onChange={(e) => set('is_essential', e.target.checked)} /> Essential (housing, food, utilities…)</label>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active</label>
      </div>
      {errors.length > 0 && f.name !== '' && <ul className="list-disc pl-5 text-sm text-red-700">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={errors.length > 0} onClick={submit}>Save</button>
        <button className={btn2} onClick={onDone}>Cancel</button>
        {!isNew && (!confirmDelete
          ? <button className="ml-auto text-xs text-red-700 underline" onClick={() => setConfirmDelete(true)}>Delete</button>
          : <button className={`${btnDanger} ml-auto`} onClick={() => { remove(f.id); onDone(); }}>Really delete</button>)}
      </div>
    </div>
  );
}
