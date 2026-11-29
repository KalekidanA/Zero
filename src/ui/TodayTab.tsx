// Tab 1 — UPDATE_01 B: total cash · tax vault pill · period statement · starter emergency fund · debt payoff order ·
// assets | liabilities + net worth · quick actions. All figures come from src/domain.
import { useMemo, useState } from 'react';
import { useApp } from '../app';
import { isDebtKind } from '../domain/accounts';
import { debtOrder } from '../domain/debt';
import { newTransaction } from '../domain/ledger';
import { balanceSheet, netWorth, starterFundProgress } from '../domain/networth';
import { periodContaining } from '../domain/periods';
import { periodStatement } from '../domain/statement';
import { budgetStatement, toPeriod } from '../domain/budget';
import { taxSetAsideFor } from '../domain/tax';
import { wealthOrDefault } from '../domain/wealthEngine';
import type { DebtStrategy } from '../domain/types';
import { parseDollars } from '../lib/money';
import { formatRate } from '../lib/rate';
import type { Tab } from '../App';
import { useBudget, useLedger, useTaxVault } from './derived';
import { centsToInput, money, monthLabel, pct, periodLabel } from './format';
import { btn, btn2, Card, inputCls } from './kit';
import { Money } from './Money';
import { setStarterTarget } from './profileActions';
import { tone } from './tokens';
import { CsvImport } from './CsvImport';
import { PayDebtForm } from './PayDebtForm';
import { taxPillText, TaxVaultModal } from './TaxVault';
import { TransactionForm } from './TransactionForm';
import { categoriesOf, defaultTxnAccount, saveTransactions } from './txnActions';

type Panel = null | 'txn' | 'pay' | 'tax' | 'csv';

const STRATEGY_HEADERS: Record<DebtStrategy, string> = {
  avalanche: 'Avalanche — highest interest first',
  snowball: 'Snowball — smallest balance first',
  custom: 'Custom — your order',
};
const PERIOD_TITLES = { biweekly: 'Bi-weekly', monthly: 'Monthly', annual: 'Annual' } as const;

export function TodayTab({ onGo }: { onGo?: (tab: Tab, debtId?: string) => void } = {}) {
  const profile = useApp((s) => s.data?.profile ?? null);
  const savedWealth = useApp((s) => s.data?.wealth ?? null);
  const { raw, current, txns, asOf } = useLedger();
  const [panel, setPanel] = useState<Panel>(null);
  const vault = useTaxVault();
  const budget = useBudget();

  const result = useMemo(() => {
    if (!profile) return null;
    const wealth = wealthOrDefault(savedWealth, profile.income_type);
    const period = profile.statement_period;
    const anchor = profile.biweekly_anchor_date;
    const range = periodContaining(period, asOf, anchor);
    const setAside = taxSetAsideFor(txns, raw, profile, range, asOf);
    const strategy = profile.debt_strategy_saved_at ? profile.debt_strategy : 'avalanche';
    return {
      nw: netWorth(current),
      sheet: balanceSheet(current),
      // With a budget the statement is planned cash flow; without one it falls back to what's been logged.
      statement: budget.capacity.hasBudget
        ? budgetStatement(budget.items, current, period, asOf, { biweeklyAnchor: anchor, taxSetAsideMonthly: budget.tax.amount, strategy })
        : periodStatement(txns, current, period, asOf, { biweeklyAnchor: anchor, taxSetAside: setAside.amount, strategy }),
      taxMissing: budget.capacity.hasBudget ? budget.tax.missing : setAside.missing,
      cap: budget.capacity,
      perPeriod: { available: toPeriod(budget.capacity.available, period), extra: toPeriod(budget.capacity.extra, period), shortfall: toPeriod(budget.capacity.shortfall, period) },
      starter: starterFundProgress(current, wealth.starter_buffer_target),
      order: debtOrder(current, strategy, { asOf }),
      strategy,
    };
  }, [profile, savedWealth, raw, current, txns, asOf, budget]);
  const categories = useMemo(() => categoriesOf(txns), [txns]);

  if (panel === 'txn' && raw.length > 0) {
    return (
      <Card>
        <h2 className="mb-3 font-medium">Add transaction</h2>
        <TransactionForm initial={newTransaction({ account_id: defaultTxnAccount(raw)!.id, date: asOf, type: 'expense', is_business: defaultTxnAccount(raw)!.is_business })}
          accounts={current} categories={categories} onCancel={() => setPanel(null)} onSave={(t) => { saveTransactions([t]); setPanel(null); }} />
      </Card>
    );
  }
  if (panel === 'pay') {
    return (
      <Card>
        <h2 className="mb-3 font-medium">Pay a debt</h2>
        <PayDebtForm accounts={current} initialDebtId={result?.order[0]?.id}
          onCancel={() => setPanel(null)} onSave={(ts) => { saveTransactions(ts); setPanel(null); }} />
      </Card>
    );
  }
  if (panel === 'csv' && raw.length > 0) return <CsvImport accounts={raw} onClose={() => setPanel(null)} />;
  if (!profile || !result) return null;
  if (raw.length === 0) {
    // Empty state: without accounts every figure below would be $0 or a misleading "short by" warning.
    return (
      <div className="space-y-3">
        <h2 className="text-xl font-semibold">Hi, {profile.display_name}</h2>
        <Card>
          <p className="font-medium">Let’s get your numbers in</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-gray-700">
            <li>Add your checking and savings accounts with today’s balances.</li>
            <li>Add each credit card and loan with its balance and APR.</li>
            <li>Log transactions as you go, or import a bank CSV.</li>
          </ol>
          {onGo && <button className={`${btn} mt-3 w-full`} onClick={() => onGo('Money')}>Add your first account</button>}
          <p className="mt-3 text-xs text-gray-600">Already use Zero on another device? Export a .zero backup there, then use Settings → Backup &amp; move devices here.</p>
        </Card>
      </div>
    );
  }

  const { nw, sheet, statement: st, starter, order, cap, perPeriod } = result;
  const monthly = profile.statement_period === 'monthly';
  const paycheck = profile.statement_period === 'biweekly' ? 'per paycheck' : 'per year';
  const hasBusinessIncome = profile.income_type !== 'w2' || txns.some((t) => t.type === 'income' && t.is_business);
  return (
    <div className="space-y-3">
      <h2 className="text-xl font-semibold">Hi, {profile.display_name}</h2>

      <Card className={`${tone.cash.bg} ${tone.cash.border}`}>
        <div className="text-sm text-emerald-800">Total cash available</div>
        <Money value={nw.cash} kind={nw.cash < 0 ? 'debt' : 'cash'} className="block text-3xl font-bold tracking-tight" />
        <p className="mt-0.5 text-xs text-emerald-800">Personal {money(nw.personal.cash)} · Business {money(nw.business.cash)}</p>
      </Card>
      {hasBusinessIncome && (
        <button className={`w-full rounded-full border px-3 py-1.5 text-left text-xs ${vault?.status === 'missing' ? 'border-red-300 text-red-700' : 'border-gray-300 text-gray-700'}`} onClick={() => setPanel('tax')}>{taxPillText(vault)}</button>
      )}
      {panel === 'tax' && vault && <TaxVaultModal vault={vault} accounts={raw} asOf={asOf} onClose={() => setPanel(null)} />}

      <Card>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="font-medium">{PERIOD_TITLES[profile.statement_period]} statement{cap.hasBudget ? ' (budget)' : ''}</h3>
          <span className="text-xs text-gray-500">{periodLabel(profile.statement_period, st.range)}</span>
        </div>
        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Income</div>
        {st.income.length === 0 && <p className="py-1 text-sm text-gray-500">No income logged this period yet.</p>}
        {st.income.map((r) => <Line key={r.key} label={r.label} value={r.amount} kind="cash" />)}
        <Line label="Total Income" value={st.totalIncome} kind="cash" strong />
        <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-rose-700">Expenses</div>
        {st.expenses.map((r) => <Line key={r.key} label={r.label} value={r.amount} kind="debt" />)}
        <Line label="Total Expenses" value={st.totalExpenses} kind="debt" strong />
        {cap.hasBudget && (
          <div className={`mt-3 rounded-md border p-3 ${cap.available < 0 ? `${tone.debt.bg} ${tone.debt.border}` : `${tone.cash.bg} ${tone.cash.border}`}`}>
            <div className="flex items-baseline justify-between gap-2 font-semibold">
              <span>Available for debt repayment</span><Money value={cap.available} kind="auto" className="text-lg" />
            </div>
            {!monthly && <p className="text-xs text-gray-700">{money(perPeriod.available)} {paycheck} · {money(cap.available)}/month</p>}
            <p className="mt-1 text-sm">
              Minimums: <Money value={cap.minimums} kind="debt" />
              {cap.focus && <> · <strong>Extra to {cap.focus.name}: <Money value={cap.extra} kind="cash" /></strong></>}
              {!monthly && cap.extra > 0 && <span className="text-xs text-gray-600"> ({money(perPeriod.extra)} {paycheck})</span>}
            </p>
            {cap.shortfall > 0 && (
              <p role="alert" className="mt-2 rounded-md bg-rose-600 p-2 text-sm font-medium text-white">
                Short {money(cap.shortfall)}/month{!monthly ? ` (${money(perPeriod.shortfall)} ${paycheck})` : ''} to cover minimums. Trim expenses or add income.
              </p>
            )}
          </div>
        )}
        <div className="mt-2 flex justify-between gap-2 border-t-2 border-gray-300 pt-2 font-bold">
          <span>Net cash flow</span><Money value={st.netCashFlow} kind="auto" />
        </div>
        {result.taxMissing && <p className="mt-1 text-xs text-red-700">Tax set-aside not calculated: {result.taxMissing}.</p>}
        <p className="mt-1 text-xs text-gray-500">Debt rows use your planned payment, else the minimum. {cap.hasBudget ? 'Other rows come from your budget.' : 'Other rows are what you’ve logged so far.'}</p>
        {cap.hasBudget
          ? onGo && <button className="mt-1 text-sm underline" onClick={() => onGo('Settings', 'budget')}>Edit budget</button>
          : onGo && (
            <button className={`${btn2} mt-2 w-full whitespace-normal text-left`} onClick={() => onGo('Settings', 'budget')}>
              Add your income and bills to see how much you can put toward debt →
            </button>
          )}
      </Card>

      <StarterFund current={starter.current} target={starter.target} progress={starter.progress} income={profile.income_type} />

      <Card>
        <h3 className="font-medium">Debt payoff order</h3>
        {order.length === 0
          ? <p className="mt-1 text-sm text-gray-500">No debts with a balance. 🎉</p>
          : <>
              <p className="text-xs text-gray-600">{STRATEGY_HEADERS[result.strategy]}</p>
              {!profile.debt_strategy_saved_at && onGo && (
                <button className="mt-0.5 text-xs underline" onClick={() => onGo('Debt')}>Choose a strategy on the Debt page</button>
              )}
              <ol className="mt-2 space-y-2">
                {order.map((d, i) => (
                  <li key={d.id}>
                    <button className={`w-full rounded-md border p-2.5 text-left ${i === 0 ? 'border-gray-900 bg-gray-50 ring-1 ring-gray-900' : 'border-gray-200'}`} onClick={() => onGo?.('Debt', d.id)}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">{i + 1}. {d.name}{i === 0 && <span className="ml-1.5 rounded bg-gray-900 px-1.5 py-0.5 text-[10px] uppercase text-white">Focus</span>}</span>
                        <Money value={d.balance} kind="debt" className="shrink-0 font-medium" />
                      </div>
                      <div className="mt-0.5 text-xs text-gray-600">
                        {formatRate(d.apr)} APR · {money(d.payment)}/mo · {d.neverPaysOff ? <span className="text-rose-700">never paid off at this payment</span> : `paid off ${monthLabel(d.payoffDate)}`}
                      </div>
                    </button>
                  </li>
                ))}
              </ol>
            </>}
      </Card>

      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <Card className={`${tone.cash.bg} ${tone.cash.border}`}>
          <h3 className="mb-1 text-sm font-medium text-emerald-800">Assets</h3>
          <Line label="Cash" value={sheet.cash} kind="cash" small />
          <Line label="Investments" value={sheet.investments} kind="cash" small />
          <Line label="Retirement" value={sheet.retirement} kind="cash" small />
          <Line label="Total" value={sheet.totalAssets} kind="cash" strong small />
        </Card>
        <Card className={`${tone.debt.bg} ${tone.debt.border}`}>
          <h3 className="mb-1 text-sm font-medium text-rose-800">Liabilities</h3>
          {sheet.liabilities.length === 0 && <p className="text-xs text-gray-600">None</p>}
          {sheet.liabilities.map((l) => <Line key={l.id} label={l.name} value={l.balance} kind="debt" small />)}
          <Line label="Total" value={sheet.totalLiabilities} kind="debt" strong small />
        </Card>
      </div>
      <Card>
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">Net worth</span>
          <Money value={sheet.netWorth} kind="auto" className="text-2xl font-bold" />
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        <button className={`${btn} flex-1 whitespace-nowrap`} onClick={() => setPanel('txn')}>+ Transaction</button>
        <button className={`${btn2} flex-1 whitespace-nowrap`} disabled={!current.some((a) => a.balance_snapshot > 0 && isDebtKind(a.kind))} onClick={() => setPanel('pay')}>Pay a debt</button>
        <button className={`${btn2} flex-1 whitespace-nowrap`} onClick={() => setPanel('csv')}>Import CSV</button>
      </div>
    </div>
  );
}

function Line({ label, value, kind, strong = false, small = false }: { label: string; value: number; kind: 'cash' | 'debt'; strong?: boolean; small?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 py-0.5 ${small ? 'text-xs' : 'text-sm'} ${strong ? 'mt-0.5 border-t border-gray-200 pt-1 font-semibold' : ''}`}>
      <span className="min-w-0 truncate">{label}</span><Money value={value} kind={kind} className="shrink-0" />
    </div>
  );
}

function StarterFund({ current, target, progress, income }: { current: number; target: number; progress: number; income: Parameters<typeof setStarterTarget>[1] }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(centsToInput(target));
  const cents = parseDollars(text);
  const valid = cents !== null && cents > 0;
  const save = () => { if (valid) { setStarterTarget(cents!, income); setEditing(false); } };
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm">Starter emergency fund: <Money value={current} kind="cash" className="font-medium" /> / {money(target)}</span>
        {!editing && <button className="shrink-0 rounded p-1 text-gray-600" aria-label="Edit starter fund target" onClick={() => { setText(centsToInput(target)); setEditing(true); }}>✎</button>}
      </div>
      {editing && (
        <div className="mt-2 flex gap-2">
          <input className={inputCls} inputMode="decimal" autoFocus value={text} aria-label="Starter fund target ($)" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <button className={btn} disabled={!valid} onClick={save}>Save</button>
          <button className={btn2} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      )}
      <div className="mt-2 h-2 rounded bg-gray-200" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded bg-emerald-600" style={{ width: pct(progress) }} />
      </div>
      <p className="mt-1 text-xs text-gray-600">{pct(progress)} · personal checking, savings and cash</p>
    </Card>
  );
}
