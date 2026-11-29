// Tab 3 — PLAN.md 8: net worth banner · account groups (add/edit/reconcile) · cash flow statement · transactions.
import { useMemo, useState } from 'react';
import { actions, useApp } from '../app';
import { ACCOUNT_GROUPS, accountGroup, isDebtKind, KIND_LABELS, newAccount, reconcileAccount, softDelete, upsertRecord } from '../domain/accounts';
import { cashFlowStatement } from '../domain/cashflow';
import { taxSetAsideFor } from '../domain/tax';
import { filterTransactions, newTransaction, TYPE_LABELS, valueSign } from '../domain/ledger';
import { netWorth } from '../domain/networth';
import { periodContaining, shiftPeriod } from '../domain/periods';
import { accountNextDue, sortAccounts } from '../domain/accountSort';
import { DEFAULT_SORT_KEY, type Account, type SortKey, type StatementPeriod, type Transaction, type TransactionType } from '../domain/types';
import { daysBetween, isISODate, today } from '../lib/date';
import { parseDollars } from '../lib/money';
import { AccountForm } from './AccountForm';
import { useBudget, useLedger } from './derived';
import { plannedVsActual } from '../domain/budget';
import { centsToInput, dayLabel, money, periodLabel, shortDayLabel } from './format';
import { Money } from './Money';
import { setProfile } from './profileActions';
import { tone } from './tokens';
import { btn, btn2, btnDanger, Card, formGrid, inputCls } from './kit';
import { STATEMENT_PERIODS } from './options';
import { TransactionForm } from './TransactionForm';
import { categoriesOf, defaultTxnAccount, deleteTransaction, saveTransactions } from './txnActions';

const saveAccount = (a: Account) => actions.update((d) => ({ ...d, accounts: upsertRecord(d.accounts, a) }));
const SECTIONS = ['Accounts', 'Cash flow', 'Transactions'] as const;
type Section = (typeof SECTIONS)[number];

export function MoneyTab() {
  const { raw, current } = useLedger();
  const [section, setSection] = useState<Section>('Accounts');
  const [editing, setEditing] = useState<Account | null>(null);
  const nw = useMemo(() => netWorth(current), [current]);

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
      <div className="grid grid-cols-2 gap-3">
        <Card className={`${tone.cash.bg} ${tone.cash.border}`}>
          <div className="text-sm text-emerald-800">Cash</div>
          <Money value={nw.cash} kind="cash" className="block text-xl font-semibold" />
        </Card>
        <Card className={`${tone.debt.bg} ${tone.debt.border}`}>
          <div className="text-sm text-rose-800">Debt</div>
          <Money value={nw.debt} kind="debt" className="block text-xl font-semibold" />
        </Card>
      </div>
      <Card>
        <div className="text-sm text-gray-600">Net worth</div>
        <Money value={nw.netWorth} kind="auto" className="block text-3xl font-bold tracking-tight" />
        <p className="mt-1 text-xs text-gray-600">
          Cash {money(nw.cash)} + Investments {money(nw.investments)} − Debt {money(nw.debt)}
        </p>
        <p className="text-xs text-gray-600">Personal {money(nw.personal.netWorth)} · Business {money(nw.business.netWorth)}</p>
      </Card>
      <div className="grid grid-cols-3 rounded border border-gray-300 text-sm">
        {SECTIONS.map((s) => (
          <button key={s} onClick={() => setSection(s)} aria-pressed={s === section} className={`p-2 ${s === section ? 'bg-gray-900 text-white' : ''}`}>{s}</button>
        ))}
      </div>
      {section === 'Accounts' && <Accounts raw={raw} current={current} onEdit={setEditing} />}
      {section === 'Cash flow' && <CashFlow />}
      {section === 'Transactions' && <Transactions />}
    </div>
  );
}

function Accounts({ raw, current, onEdit }: { raw: Account[]; current: Account[]; onEdit: (a: Account) => void }) {
  const [reconciling, setReconciling] = useState<string | null>(null);
  const sortKey = useApp((s) => s.data?.profile?.account_sort ?? DEFAULT_SORT_KEY);
  const asOf = today();
  const bal = new Map(current.map((a) => [a.id, a.balance_snapshot]));
  const sorted = useMemo(() => {
    const rawById = new Map(raw.map((a) => [a.id, a]));
    return sortAccounts(current, sortKey, asOf).flatMap((a) => rawById.get(a.id) ?? []);
  }, [raw, current, sortKey, asOf]);
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Accounts</h2>
        <button className={btn} onClick={() => onEdit(newAccount('checking', today()))}>+ Add account</button>
      </div>
      {raw.length === 0 && <p className="text-sm text-gray-500">No accounts yet. Add your checking account, cards and loans.</p>}
      {raw.length > 1 && <SortSelect value={sortKey} onChange={(k) => setProfile({ account_sort: k })} />}
      {ACCOUNT_GROUPS.map((g) => {
        const list = sorted.filter((a) => accountGroup(a.kind) === g);
        if (!list.length) return null;
        return (
          <Card key={g}>
            <h3 className="mb-2 font-medium">{g}</h3>
            <ul className="divide-y">
              {list.map((a) => {
                const now = bal.get(a.id) ?? a.balance_snapshot;
                const due = accountNextDue(a, asOf);
                const dueIn = due ? daysBetween(asOf, due) : null;
                return (
                  <li key={a.id} className="py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{a.name} <Badge business={a.is_business} /></div>
                        <div className="text-xs text-gray-500">
                          {KIND_LABELS[a.kind]}{a.institution ? ` · ${a.institution}` : ''} · reconciled {dayLabel(a.snapshot_date)}
                          {now !== a.balance_snapshot ? ` at ${money(a.balance_snapshot)}` : ''}
                        </div>
                        {due && dueIn !== null && (
                          <div className={`text-xs ${dueIn <= 3 ? 'font-medium text-amber-600' : 'text-gray-600'}`}>
                            Due {shortDayLabel(due)} · {dueIn === 0 ? 'today' : dueIn === 1 ? 'tomorrow' : `in ${dueIn} days`}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 text-right text-sm">{isDebtKind(a.kind) ? <><Money value={now} kind="debt" /> owed</> : <Money value={now} kind={now < 0 ? 'debt' : 'cash'} />}</div>
                    </div>
                    <div className="mt-1 flex gap-2">
                      <button className="text-xs underline" onClick={() => onEdit(a)}>Edit</button>
                      <button className="text-xs underline" onClick={() => setReconciling(reconciling === a.id ? null : a.id)}>Reconcile</button>
                    </div>
                    {reconciling === a.id && <Reconcile account={a} currentBalance={now} onDone={() => setReconciling(null)} />}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </>
  );
}

const SORT_OPTIONS: readonly (readonly [SortKey, string])[] = [
  ['due_soonest', 'Next due date'], ['balance_desc', 'Balance (high → low)'], ['balance_asc', 'Balance (low → high)'],
  ['apr_desc', 'Interest rate'], ['interest_desc', 'Monthly interest'], ['name_asc', 'Name'],
];

/** Native <select> (best picker on phones), styled: sort icon left, chevron right, 44px tall. */
function SortSelect({ value, onChange }: { value: SortKey; onChange: (k: SortKey) => void }) {
  return (
    <label className="relative block">
      <span className="sr-only">Sort accounts</span>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-gray-500">⇅</span>
      <select className="box-border h-11 w-full min-w-0 appearance-none rounded-xl border border-gray-200 bg-white pr-9 pl-9 text-base shadow-sm focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
        value={value} onChange={(e) => onChange(e.target.value as SortKey)}>
        {SORT_OPTIONS.map(([k, l]) => <option key={k} value={k}>Sort: {l}</option>)}
      </select>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-gray-500">▾</span>
    </label>
  );
}

const Badge = ({ business }: { business: boolean }) => (
  <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] uppercase ${business ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-700'}`}>{business ? 'Business' : 'Personal'}</span>
);

function Reconcile({ account, currentBalance, onDone }: { account: Account; currentBalance: number; onDone: () => void }) {
  const [bal, setBal] = useState(centsToInput(currentBalance));
  const [date, setDate] = useState(today());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cents = parseDollars(bal);
  const valid = cents !== null && isISODate(date) && !(isDebtKind(account.kind) && cents < 0);
  return (
    <div className="mt-2 space-y-2 rounded bg-gray-50 p-2">
      <p className="text-xs text-gray-600">Enter the real balance from your statement or app. It becomes the new starting point; only transactions after this date change it.</p>
      <div className={formGrid}>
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

function CashFlow() {
  const profile = useApp((s) => s.data?.profile ?? null);
  const { raw, txns, asOf } = useLedger();
  const [kind, setKind] = useState<StatementPeriod>(profile?.statement_period ?? 'monthly');
  const anchor = profile?.biweekly_anchor_date;
  const [offset, setOffset] = useState(0);
  const range = useMemo(() => shiftPeriod(kind, periodContaining(kind, asOf, anchor), offset, anchor), [kind, asOf, anchor, offset]);
  const setAside = useMemo(() => (profile ? taxSetAsideFor(txns, raw, profile, range, asOf) : { amount: 0 }), [profile, txns, raw, range, asOf]);
  const cf = useMemo(() => cashFlowStatement(txns, raw, range, { taxSetAside: setAside.amount }), [txns, raw, range, setAside.amount]);
  const { capacity } = useBudget();
  const pva = useMemo(() => (capacity.hasBudget ? plannedVsActual(capacity, cf, kind) : null), [capacity, cf, kind]);
  const Row = ({ label, value, sign = '−', strong = false }: { label: string; value: number; sign?: string; strong?: boolean }) => (
    <div className={`flex justify-between py-1 text-sm ${strong ? 'border-t font-semibold' : ''}`}>
      <span>{label}</span><span className="tabular-nums">{sign} {money(value)}</span>
    </div>
  );
  return (
    <Card>
      <div className="mb-2 grid grid-cols-3 rounded border border-gray-300 text-xs">
        {STATEMENT_PERIODS.map(([k, l]) => (
          <button key={k} aria-pressed={k === kind} className={`p-1.5 ${k === kind ? 'bg-gray-900 text-white' : ''}`} onClick={() => { setKind(k); setOffset(0); }}>{l}</button>
        ))}
      </div>
      {kind === 'biweekly' && !anchor && <p className="mb-2 text-xs text-gray-500">Set a bi-weekly start date in Settings to line windows up with your pay periods.</p>}
      <div className="mb-2 flex items-center justify-between">
        <button className={btn2} onClick={() => setOffset(offset - 1)} aria-label="Previous period">←</button>
        <span className="text-sm font-medium">{periodLabel(kind, range)}</span>
        <button className={btn2} onClick={() => setOffset(offset + 1)} disabled={offset >= 0} aria-label="Next period">→</button>
      </div>
      <Row label="W-2 / personal income" value={cf.personalIncome} sign="+" />
      <Row label="1099 / business income" value={cf.businessIncome} sign="+" />
      <Row label="Gross income" value={cf.grossIncome} sign="" strong />
      <Row label="Estimated tax set-aside" value={cf.taxSetAside} />
      <Row label={`Essential expenses (incl. ${money(cf.essentialInterest)} interest)`} value={cf.essential} />
      <Row label="Discretionary expenses" value={cf.discretionary} />
      <Row label="Business operating expenses" value={cf.business} />
      <div className={`flex justify-between border-t py-1 font-semibold ${cf.netCashFlow < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
        <span>Net cash flow ({cf.netCashFlow < 0 ? 'deficit' : 'surplus'})</span><span className="tabular-nums">{money(cf.netCashFlow)}</span>
      </div>
      {pva && (
        <div className="mt-2 rounded-md bg-gray-50 p-2 text-sm">
          <div className="mb-1 grid grid-cols-[1fr_auto_auto] gap-x-3 text-xs text-gray-600"><span>Planned vs Actual</span><span className="text-right">Planned</span><span className="text-right">Actual</span></div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3">
            <span>Total income</span><Money value={pva.plannedIncome} kind="cash" className="text-right" /><Money value={pva.actualIncome} kind="cash" className="text-right" />
            <span>Total expenses</span><Money value={pva.plannedExpenses} kind="debt" className="text-right" /><Money value={pva.actualExpenses} kind="debt" className="text-right" />
          </div>
          <p className={`mt-1 text-xs ${pva.expenseDiff > 0 ? 'font-medium text-rose-700' : 'text-emerald-700'}`}>
            {pva.expenseDiff > 0 ? `Spending is ${money(pva.expenseDiff)} over budget this period.` : `Spending is ${money(-pva.expenseDiff)} under budget this period.`}
          </p>
          <p className="text-xs text-gray-500">Expenses here leave out debt payments and interest (they come from the Debt tab).</p>
        </div>
      )}
      <p className="mt-2 text-xs text-gray-600">Info: debt principal paid {money(cf.debtPrincipalPaid)} · estimated tax paid {money(cf.taxPaid)}. Transfers between your accounts aren’t counted.</p>
      {setAside.missing
        ? <p className="text-xs text-red-700">Tax set-aside not calculated: {setAside.missing}.</p>
        : <p className="text-xs text-gray-500">Tax set-aside = this period’s 1099/business income × the tax vault’s reserve rate.</p>}
    </Card>
  );
}

const TXN_TYPES = [['all', 'All types'], ...(Object.keys(TYPE_LABELS) as TransactionType[]).map((t) => [t, TYPE_LABELS[t]] as const)] as const;

export function Transactions() {
  const { raw, current, txns, byId } = useLedger();
  const [search, setSearch] = useState('');
  const [type, setType] = useState<TransactionType | 'all'>('all');
  const [accountId, setAccountId] = useState('all');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [limit, setLimit] = useState(100);
  const list = useMemo(() => filterTransactions(txns, { search, type, accountId }), [txns, search, type, accountId]);
  const categories = useMemo(() => categoriesOf(txns), [txns]);

  if (editing) {
    const isNew = !txns.some((t) => t.id === editing.id);
    return (
      <Card>
        <h2 className="mb-3 font-medium">{isNew ? 'Add transaction' : 'Edit transaction'}</h2>
        <TransactionForm initial={editing} accounts={current} categories={categories}
          onCancel={() => setEditing(null)}
          onSave={(t) => { saveTransactions([t]); setEditing(null); }}
          onDelete={isNew ? undefined : () => { deleteTransaction(editing.id); setEditing(null); }} />
      </Card>
    );
  }
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-medium">Transactions</h2>
        <button className={btn} disabled={raw.length === 0} onClick={() => setEditing(newTransaction({ account_id: defaultTxnAccount(raw)!.id, date: today(), type: 'expense', is_business: defaultTxnAccount(raw)!.is_business }))}>+ Transaction</button>
      </div>
      <div className="space-y-2">
        <input className={inputCls} placeholder="Search merchant, category, notes" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className={formGrid}>
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as TransactionType | 'all')}>
            {TXN_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className={inputCls} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="all">All accounts</option>
            {raw.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </div>
      {list.length === 0 && <p className="mt-3 text-sm text-gray-500">No transactions{search || type !== 'all' || accountId !== 'all' ? ' match' : ' yet'}.</p>}
      <ul className="mt-2 divide-y">
        {list.slice(0, limit).map((t) => {
          const a = byId.get(t.account_id);
          const dst = t.transfer_account_id ? byId.get(t.transfer_account_id) : undefined;
          const value = a ? t.amount * valueSign(a.kind) : t.amount; // + = money in / net worth up
          return (
            <li key={t.id}>
              <button className="flex w-full items-start justify-between gap-2 py-2 text-left" onClick={() => setEditing(t)}>
                <div className="min-w-0">
                  <div className="truncate text-sm">{t.merchant || TYPE_LABELS[t.type]}</div>
                  <div className="text-xs text-gray-500">
                    {dayLabel(t.date)} · {TYPE_LABELS[t.type]}{t.category ? ` · ${t.category}` : ''} · {a?.name ?? 'deleted account'}{dst ? ` → ${dst.name}` : ''}
                    {t.interest_portion ? ` · ${money(t.interest_portion)} interest` : ''}{t.is_business ? ' · business' : ''}
                  </div>
                </div>
                <span className={`shrink-0 text-sm tabular-nums ${t.type === 'transfer' ? 'text-gray-600' : value >= 0 ? 'text-emerald-700' : ''}`}>
                  {t.type === 'transfer' ? money(Math.abs(t.amount)) : `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > limit && <button className={`${btn2} mt-2 w-full`} onClick={() => setLimit(limit + 100)}>Show more ({list.length - limit} left)</button>}
    </Card>
  );
}
