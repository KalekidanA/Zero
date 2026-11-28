// Tab 3 (Phase 2 part): account groups with Personal/Business badges + add / edit / reconcile / delete.
// Net worth, cash flow and transactions arrive in Phase 3.
import { useState } from 'react';
import { actions, useApp } from '../app';
import { ACCOUNT_GROUPS, accountGroup, isDebtKind, KIND_LABELS, live, newAccount, reconcileAccount, softDelete, upsertRecord } from '../domain/accounts';
import type { Account } from '../domain/types';
import { isISODate, today } from '../lib/date';
import { parseDollars } from '../lib/money';
import { AccountForm } from './AccountForm';
import { centsToInput, dayLabel, money } from './format';
import { btn, btn2, btnDanger, Card, inputCls } from './kit';

const NONE: Account[] = [];
const saveAccount = (a: Account) => actions.update((d) => ({ ...d, accounts: upsertRecord(d.accounts, a) }));

export function MoneyTab() {
  const all = useApp((s) => s.data?.accounts ?? NONE);
  const accounts = live(all);
  const [editing, setEditing] = useState<Account | null>(null);
  const [reconciling, setReconciling] = useState<string | null>(null);

  if (editing) {
    return (
      <Card>
        <h2 className="mb-3 font-medium">{editing.name ? `Edit ${editing.name}` : 'Add account'}</h2>
        <AccountForm initial={editing} onCancel={() => setEditing(null)} onSave={(a) => { saveAccount(a); setEditing(null); }} />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Accounts</h2>
        <button className={btn} onClick={() => setEditing(newAccount('checking', today()))}>+ Add account</button>
      </div>
      {accounts.length === 0 && <p className="text-sm text-gray-500">No accounts yet. Add your checking account, cards and loans.</p>}
      {ACCOUNT_GROUPS.map((g) => {
        const list = accounts.filter((a) => accountGroup(a.kind) === g);
        if (!list.length) return null;
        return (
          <Card key={g}>
            <h3 className="mb-2 font-medium">{g}</h3>
            <ul className="divide-y">
              {list.map((a) => (
                <li key={a.id} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium">{a.name} <Badge business={a.is_business} /></div>
                      <div className="text-xs text-gray-500">{KIND_LABELS[a.kind]}{a.institution ? ` · ${a.institution}` : ''} · as of {dayLabel(a.snapshot_date)}</div>
                    </div>
                    <div className="text-right text-sm tabular-nums">{isDebtKind(a.kind) ? `${money(a.balance_snapshot)} owed` : money(a.balance_snapshot)}</div>
                  </div>
                  <div className="mt-1 flex gap-2">
                    <button className="text-xs underline" onClick={() => setEditing(a)}>Edit</button>
                    <button className="text-xs underline" onClick={() => setReconciling(reconciling === a.id ? null : a.id)}>Reconcile</button>
                  </div>
                  {reconciling === a.id && <Reconcile account={a} onDone={() => setReconciling(null)} />}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

const Badge = ({ business }: { business: boolean }) => (
  <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] uppercase ${business ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-700'}`}>{business ? 'Business' : 'Personal'}</span>
);

function Reconcile({ account, onDone }: { account: Account; onDone: () => void }) {
  const [bal, setBal] = useState(centsToInput(account.balance_snapshot));
  const [date, setDate] = useState(today());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cents = parseDollars(bal);
  const valid = cents !== null && isISODate(date) && !(isDebtKind(account.kind) && cents < 0);
  return (
    <div className="mt-2 space-y-2 rounded bg-gray-50 p-2">
      <p className="text-xs text-gray-600">Enter the real balance from your statement or app. This becomes the new starting point.</p>
      <div className="grid grid-cols-2 gap-2">
        <input className={inputCls} inputMode="decimal" value={bal} onChange={(e) => setBal(e.target.value)} aria-label="Statement balance" />
        <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Balance date" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btn} disabled={!valid} onClick={() => { saveAccount(reconcileAccount(account, cents!, date)); onDone(); }}>Save balance</button>
        <button className={btn2} onClick={onDone}>Cancel</button>
        {!confirmDelete
          ? <button className="ml-auto text-xs text-red-700 underline" onClick={() => setConfirmDelete(true)}>Delete account</button>
          : <button className={`${btnDanger} ml-auto`} onClick={() => { actions.update((d) => ({ ...d, accounts: softDelete(d.accounts, account.id) })); onDone(); }}>Really delete {account.name}</button>}
      </div>
    </div>
  );
}
