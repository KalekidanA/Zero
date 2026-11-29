// Tab 1 — PLAN.md 8: spendable cash · tax vault pill · current milestone + progress · current debt target · quick actions.
import { useMemo, useState } from 'react';
import { useApp } from '../app';
import { isDebtKind } from '../domain/accounts';
import { newTransaction } from '../domain/ledger';
import { spendableCash } from '../domain/spendable';
import { evaluateMilestone, wealthOrDefault } from '../domain/wealthEngine';
import { useLedger, useTaxVault } from './derived';
import { dayLabel, money, pct } from './format';
import { btn, btn2, Card } from './kit';
import { CsvImport } from './CsvImport';
import { PayDebtForm } from './PayDebtForm';
import { taxPillText, TaxVaultModal } from './TaxVault';
import { TransactionForm } from './TransactionForm';
import { categoriesOf, defaultTxnAccount, saveTransactions } from './txnActions';

type Panel = null | 'txn' | 'pay' | 'tax' | 'csv';

export function TodayTab({ onGo }: { onGo?: (tab: 'Money') => void } = {}) {
  const profile = useApp((s) => s.data?.profile ?? null);
  const savedWealth = useApp((s) => s.data?.wealth ?? null);
  const { raw, current, txns, asOf } = useLedger();
  const [panel, setPanel] = useState<Panel>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const vault = useTaxVault();
  const unpaidTaxReserve = vault?.status === 'ok' ? vault.unpaid : 0;

  const result = useMemo(() => {
    if (!profile) return null;
    const wealth = wealthOrDefault(savedWealth, profile.income_type);
    const milestone = evaluateMilestone({ accounts: current, txns, profile, wealth, asOf });
    const spend = spendableCash({ accounts: current, txns, asOf, wealth, stage: milestone.stage, essentialMonthly: milestone.essential.amount, unpaidTaxReserve });
    return { milestone, spend, wealth };
  }, [profile, savedWealth, current, txns, asOf, unpaidTaxReserve]);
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
        <PayDebtForm accounts={current} initialDebtId={result?.milestone.debtTarget?.account.id}
          onCancel={() => setPanel(null)} onSave={(ts) => { saveTransactions(ts); setPanel(null); }} />
      </Card>
    );
  }
  if (panel === 'csv' && raw.length > 0) return <CsvImport accounts={raw} onClose={() => setPanel(null)} />;
  if (!profile || !result) return null;
  const { milestone: m, spend: s } = result;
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

  return (
    <div className="space-y-3">
      <h2 className="text-xl font-semibold">Hi, {profile.display_name}</h2>
      <Card className="bg-slate-100">
        <div className="text-sm text-gray-600">Spendable cash</div>
        <div className={`text-3xl font-bold tracking-tight tabular-nums ${s.spendable < 0 ? 'text-red-700' : ''}`}>{money(s.spendable)}</div>
        {s.spendable < 0 && <p className="text-xs text-red-700">You’re {money(-s.spendable)} short of your buffer and bills due this month.</p>}
        <button className="mt-1 text-xs underline" onClick={() => setShowBreakdown(!showBreakdown)}>{showBreakdown ? 'Hide' : 'How is this worked out?'}</button>
        {showBreakdown && (
          <div className="mt-1 space-y-0.5 text-xs text-gray-700">
            <div>Personal cash {money(s.liquidCash)}</div>
            <div>− tax reserve {money(s.taxReserve)}</div>
            <div>− {s.bufferKind === 'starter' ? 'starter safety buffer' : `emergency fund (${result.wealth.emergency_fund_months} months of essentials)`} {money(s.buffer)}</div>
            <div>− payments still due this month {money(s.minimumsDue)}</div>
            {s.due.filter((d) => d.remaining > 0).map((d) => (
              <div key={d.account.id} className="pl-3 text-gray-500">{d.account.name}: {money(d.remaining)} by {dayLabel(d.dueDate)}</div>
            ))}
          </div>
        )}
      </Card>
      <button className={`w-full rounded-full border px-3 py-1.5 text-left text-xs ${vault?.status === 'missing' ? 'border-red-300 text-red-700' : 'border-gray-300 text-gray-700'}`} onClick={() => setPanel('tax')}>{taxPillText(vault)}</button>
      {panel === 'tax' && vault && <TaxVaultModal vault={vault} accounts={raw} asOf={asOf} onClose={() => setPanel(null)} />}
      <Card>
        <div className="text-sm text-gray-600">Milestone {m.stage} of 7{m.overridden ? ' (set manually)' : ''}</div>
        <p className="font-medium">{m.name}</p>
        {m.progress !== null && (
          <>
            <div className="mt-2 h-2 rounded bg-gray-200" role="progressbar" aria-valuenow={Math.round(m.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-2 rounded bg-emerald-600" style={{ width: pct(m.progress) }} />
            </div>
            <p className="mt-1 text-xs text-gray-600">{money(m.current!)} of {money(m.target!)} · {pct(m.progress)}</p>
          </>
        )}
        {m.stage === 3 && m.essential.source === 'estimate' && <p className="mt-1 text-xs text-gray-500">Using your essential-spending estimate until 3 months of transactions exist.</p>}
        {m.tip && <p className="mt-2 text-sm">{m.tip}</p>}
      </Card>
      <Card>
        <div className="text-sm text-gray-600">Current debt target</div>
        {m.debtTarget
          ? <p className="mt-1">Put extra money on <strong>{m.debtTarget.account.name}</strong>: {money(m.debtTarget.payment)} this month.</p>
          : <p className="mt-1 text-sm text-gray-500">{m.stage === 2 ? 'Set a monthly debt budget in the Debt tab to get a target.' : 'No debt target right now.'}</p>}
      </Card>
      <div className="flex flex-wrap gap-2">
        <button className={`${btn} flex-1 whitespace-nowrap`} onClick={() => setPanel('txn')}>+ Transaction</button>
        <button className={`${btn2} flex-1 whitespace-nowrap`} disabled={!current.some((a) => a.balance_snapshot > 0 && isDebtKind(a.kind))} onClick={() => setPanel('pay')}>Pay a debt</button>
        <button className={`${btn2} flex-1 whitespace-nowrap`} onClick={() => setPanel('csv')}>Import CSV</button>
      </div>
    </div>
  );
}
