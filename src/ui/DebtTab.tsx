// Tab 2 — PLAN.md 3.4. All numbers come from src/domain/debt; this file only formats them.
import { useMemo, useState } from 'react';
import { actions, useApp } from '../app';
import { patchRecord } from '../domain/accounts';
import {
  compareStrategies, currentTarget, debtSummary, firstClearedName, payoffPlan, planDebts, strategyTakeaway, whatIfProjection,
  type PerDebt, type PlanResult,
} from '../domain/debt';
import type { Account, DebtStrategy } from '../domain/types';
import { today } from '../lib/date';
import { parseDollars } from '../lib/money';
import { formatRate } from '../lib/rate';
import { centsToInput, money, monthLabel, moneyOrDash, pct } from './format';
import { btn, btn2, Card, formGrid, inputCls } from './kit';
import { useBudget, useLedger } from './derived';
import { Money } from './Money';
import { planBudget } from '../domain/budget';
import { STRATEGIES } from './options';
import { setProfile } from './profileActions';


export function DebtTab({ initialOpenId }: { initialOpenId?: string } = {}) {
  // Balances re-based to today (snapshot + transactions). Saves patch the stored record by id.
  const { current: accounts, asOf } = useLedger();
  const summary = useMemo(() => debtSummary(accounts, asOf), [accounts, asOf]);
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const open = accounts.find((a) => a.id === openId);

  if (open) return <DebtDetail account={open} onBack={() => setOpenId(null)} />;
  const t = summary.totals;
  return (
    <div className="space-y-4">
      <Card className="bg-slate-100">
        {summary.debts.length === 0
          ? <p className="text-sm">No debts with a balance. Add cards and loans in the Money tab.</p>
          : <>
              <p className="text-base">You are paying <strong className="text-lg">{money(t.totalMonthlyInterest)}/month</strong> in interest across all debts ({money(t.totalDailyInterest)}/day).</p>
              <p className="mt-1 text-xs text-gray-600">Total owed {money(t.totalDebt)} · average APR {formatRate(t.weightedAvgApr)} · minimums {money(t.totalMinimums)}/mo</p>
              {t.anyNeverPaysOff && <p className="mt-1 text-sm font-medium text-red-700">At least one debt never gets paid off at its current payment.</p>}
            </>}
      </Card>
      <ul className="space-y-2">
        {summary.debts.map((d) => <li key={d.id}><DebtRow d={d} onOpen={() => setOpenId(d.id)} /></li>)}
      </ul>
      {summary.debts.length > 0 && <StrategyPanel accounts={accounts} />}
    </div>
  );
}

function DebtRow({ d, onOpen }: { d: PerDebt; onOpen: () => void }) {
  const interestPart = Math.min(d.interestThisMonth, d.minPayment);
  const principalPart = Math.max(0, d.principalPortionOfMin);
  const total = interestPart + principalPart || 1;
  return (
    <button className="w-full rounded border border-gray-200 p-3 text-left" onClick={onOpen}>
      <div className="flex justify-between gap-2">
        <span className="font-medium">{d.name}</span>
        <span className="tabular-nums">{money(d.balance)}</span>
      </div>
      <div className="text-xs text-gray-600">
        {formatRate(d.apr)} APR{d.promoUntil && <> · <span className="text-green-700">promo until {monthLabel(d.promoUntil)}</span></>}
        {d.utilization !== null && <> · {pct(d.utilization)} used</>}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-3 text-sm">
        <span>Interest this month</span><span className="text-right tabular-nums">{money(d.interestThisMonth)}</span>
        <span>Minimum</span><span className="text-right tabular-nums">{money(d.minPayment)}</span>
      </div>
      <div className="mt-1 flex h-2 overflow-hidden rounded bg-gray-100" title="Of the minimum: principal vs interest">
        <div className="bg-emerald-600" style={{ width: `${(principalPart / total) * 100}%` }} />
        <div className="bg-red-500" style={{ width: `${(interestPart / total) * 100}%` }} />
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] text-gray-600">
        <span>Principal {money(principalPart)}</span><span>Interest {money(interestPart)}</span>
      </div>
      <div className="mt-2 text-sm">
        <Payoff label="At minimum" p={d.atMinimum} />
        {d.atPlanned && <Payoff label="At your planned payment" p={d.atPlanned} />}
        {d.interestSaved !== null && d.interestSaved > 0 && <p className="text-emerald-700">Interest saved by paying planned: {money(d.interestSaved)}</p>}
      </div>
    </button>
  );
}

function Payoff({ label, p }: { label: string; p: { payoffDate: string | null; totalInterest: number; neverPaysOff: boolean; months: number | null } }) {
  if (p.neverPaysOff) return <p className="font-medium text-red-700">{label}: this payment never pays it off.</p>;
  return <p>{label}: paid off {monthLabel(p.payoffDate)} ({p.months} mo), {money(p.totalInterest)} interest</p>;
}

function DebtDetail({ account, onBack }: { account: Account; onBack: () => void }) {
  const [monthly, setMonthly] = useState('');
  const [lump, setLump] = useState('');
  const [showAll, setShowAll] = useState(false);
  const m = monthly.trim() ? parseDollars(monthly) : undefined;
  const l = lump.trim() ? parseDollars(lump) : undefined;
  const bad = m === null || l === null || (m ?? 0) < 0 || (l ?? 0) < 0;
  const r = useMemo(
    () => whatIfProjection(account, bad ? {} : { monthly: m ?? undefined, lumpSum: l ?? undefined }, today()),
    [account, bad, m, l],
  );
  const rows = showAll ? r.scenario.schedule : r.scenario.schedule.slice(0, 24);
  const isCard = account.kind === 'credit_card';
  return (
    <div className="space-y-3">
      <button className="text-sm underline" onClick={onBack}>← All debts</button>
      <h2 className="text-lg font-medium">{account.name}</h2>
      <Card>
        <p className="mb-2 text-sm">What if I pay…</p>
        <div className={formGrid}>
          <label className="text-xs">$ per month<input className={inputCls} inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder={centsToInput(r.baseline.schedule[0]?.payment)} /></label>
          <label className="text-xs">Lump sum now ($)<input className={inputCls} inputMode="decimal" value={lump} onChange={(e) => setLump(e.target.value)} placeholder="0.00" /></label>
        </div>
        {bad && <p className="mt-1 text-xs text-red-700">Enter dollar amounts.</p>}
        <div className="mt-2 text-sm">
          <Payoff label="Current plan" p={r.baseline} />
          <Payoff label="This scenario" p={r.scenario} />
          {r.monthsSaved !== null && r.interestSaved !== null && (r.monthsSaved !== 0 || r.interestSaved !== 0) && (
            <p className={r.interestSaved >= 0 ? 'text-emerald-700' : 'text-red-700'}>
              {r.interestSaved >= 0 ? 'Saves' : 'Costs'} {money(Math.abs(r.interestSaved))} interest and {Math.abs(r.monthsSaved)} months {r.monthsSaved >= 0 ? 'sooner' : 'later'}.
            </p>
          )}
        </div>
        {isCard && m !== undefined && m !== null && !bad && m !== account.planned_payment && (
          <button className={`${btn2} mt-2`} onClick={() => actions.update((d) => ({ ...d, accounts: patchRecord(d.accounts, account.id, { planned_payment: m }) }))}>
            Make {money(m)} my planned payment
          </button>
        )}
      </Card>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs tabular-nums">
          <thead><tr className="border-b text-gray-600"><th className="py-1 text-left">Month</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Balance</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.n} className="border-b border-gray-100">
                <td className="py-1 text-left">{monthLabel(row.date)}</td>
                <td>{money(row.payment)}</td><td>{money(row.interest)}</td><td>{money(row.principal + row.extra)}</td><td>{money(row.balanceAfter)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {r.scenario.schedule.length > 24 && <button className="mt-2 text-sm underline" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${r.scenario.schedule.length} months`}</button>}
      </div>
    </div>
  );
}

function StrategyPanel({ accounts }: { accounts: Account[] }) {
  const profile = useApp((s) => s.data?.profile ?? null);
  const [includeMortgage, setIncludeMortgage] = useState(false);
  const [budgetText, setBudgetText] = useState(centsToInput(profile?.monthly_debt_budget));
  // UPDATE_01 F4: default to "Available for debt repayment" from the budget; "Use a custom amount" switches to the typed one.
  const { capacity } = useBudget();
  const fromBudget = capacity.hasBudget && (profile?.debt_budget_source ?? 'budget') === 'budget';
  const budgetAmount = planBudget(capacity, includeMortgage);
  const budget = fromBudget ? budgetAmount : budgetText.trim() ? parseDollars(budgetText) : null;
  const asOf = today();
  const opts = { asOf, includeMortgage };
  const cmp = budget && budget > 0 ? compareStrategies(accounts, budget, opts) : null;
  const savedStrategy = profile?.debt_strategy ?? 'avalanche';
  // Tapping a strategy only previews it; "Use … as my plan" saves it (UPDATE_01 C).
  const [strategy, setPreview] = useState<DebtStrategy>(savedStrategy);
  const [toast, setToast] = useState(false);
  const isCurrent = strategy === savedStrategy && !!profile?.debt_strategy_saved_at;
  const strategyName = STRATEGIES.find(([v]) => v === strategy)![1].replace(/ \(.*\)$/, '');
  const savePlan = () => {
    setProfile({ debt_strategy: strategy, debt_strategy_saved_at: new Date().toISOString() });
    setToast(true);
    window.setTimeout(() => setToast(false), 2000);
  };
  const custom = budget && strategy === 'custom' ? payoffPlan(accounts, budget, 'custom', opts) : null;
  const target = budget ? currentTarget(accounts, budget, strategy, opts) : null;
  const debts = planDebts(accounts, includeMortgage);

  const saveBudget = () => { if (budget !== null && budget >= 0 && budget !== profile?.monthly_debt_budget) setProfile({ monthly_debt_budget: budget }); };
  const move = (id: string, dir: -1 | 1) => {
    const order = [...debts].sort((a, b) => (a.custom_priority ?? 1e9) - (b.custom_priority ?? 1e9));
    const i = order.findIndex((a) => a.id === id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    actions.update((d) => ({ ...d, accounts: order.reduce((acc, a, k) => patchRecord(acc, a.id, { custom_priority: k + 1 }), d.accounts) }));
  };

  return (
    <Card>
      <h2 className="mb-2 font-medium">Payoff strategy</h2>
      {fromBudget ? (
        <div className="rounded-md bg-gray-50 p-2 text-sm">
          <div className="flex justify-between gap-2"><span>Monthly debt budget <span className="text-xs text-gray-600">(From your budget)</span></span><Money value={budgetAmount} kind="auto" className="font-semibold" /></div>
          {!includeMortgage && capacity.mortgageMinimums > 0 && <p className="text-xs text-gray-600">Available for debt repayment {money(capacity.available)} − mortgage payment {money(capacity.mortgageMinimums)}</p>}
          {budgetAmount <= 0 && <p className="text-xs text-rose-700">Your budget leaves nothing for debt. Trim expenses or add income, or use a custom amount.</p>}
        </div>
      ) : (
        <div className="flex items-end gap-2">
          <label className="flex-1 text-sm">Monthly debt budget ($)
            <input className={inputCls} inputMode="decimal" value={budgetText} onChange={(e) => setBudgetText(e.target.value)} onBlur={saveBudget} onKeyDown={(e) => e.key === 'Enter' && saveBudget()} />
          </label>
        </div>
      )}
      {capacity.hasBudget && (
        <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={!fromBudget} onChange={(e) => setProfile({ debt_budget_source: e.target.checked ? 'custom' : 'budget' })} /> Use a custom amount</label>
      )}
      <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={includeMortgage} onChange={(e) => setIncludeMortgage(e.target.checked)} /> Include mortgage</label>
      {!fromBudget && budget === null && budgetText.trim() !== '' && <p className="text-xs text-red-700">Enter a dollar amount.</p>}
      {cmp && (
        <>
          <div className="mt-3 grid grid-cols-1 gap-2 text-xs min-[420px]:grid-cols-3">
            <PlanCol title="Avalanche" r={cmp.avalanche} selected={strategy === 'avalanche'} onPick={() => setPreview('avalanche')} />
            <PlanCol title="Snowball" r={cmp.snowball} selected={strategy === 'snowball'} onPick={() => setPreview('snowball')} />
            <PlanCol title="Minimums only" r={cmp.minimumsOnly} />
          </div>
          {strategyTakeaway(cmp) && <p className="mt-2 text-sm font-medium">{strategyTakeaway(cmp)}</p>}
        </>
      )}
      <div className="mt-3 space-y-1">
        {STRATEGIES.map(([v, label]) => (
          <label key={v} className="flex items-center gap-2 text-sm">
            <input type="radio" name="strategy" checked={strategy === v} onChange={() => setPreview(v as DebtStrategy)} /> {label}{v === savedStrategy && <span className="text-xs text-emerald-700">(current plan)</span>}
          </label>
        ))}
      </div>
      {strategy === 'custom' && (
        <div className="mt-2">
          <ol className="space-y-1 text-sm">
            {[...debts].sort((a, b) => (a.custom_priority ?? 1e9) - (b.custom_priority ?? 1e9)).map((a, i) => (
              <li key={a.id} className="flex items-center gap-2">
                <span className="w-5 text-right">{i + 1}.</span><span className="flex-1">{a.name}</span>
                <button className={btn2} onClick={() => move(a.id, -1)} aria-label={`Move ${a.name} up`}>↑</button>
                <button className={btn2} onClick={() => move(a.id, 1)} aria-label={`Move ${a.name} down`}>↓</button>
              </li>
            ))}
          </ol>
          {custom && <div className="mt-2 text-xs"><PlanCol title="Custom" r={custom} /></div>}
        </div>
      )}
      <button className={`${btn} mt-3 min-h-11 w-full`} disabled={isCurrent} onClick={savePlan}>
        {isCurrent ? '✓ Current plan' : `Use ${strategyName} as my plan`}
      </button>
      {toast && <p role="status" className="mt-2 rounded-md bg-emerald-50 p-2 text-center text-sm text-emerald-700">Plan saved</p>}
      {target && <p className="mt-3 rounded bg-gray-900 p-2 text-sm text-white">Current target: <strong>{target.account.name}</strong> — pay {money(target.payment)} this month.</p>}
      {!budget && !fromBudget && <p className="mt-2 text-xs text-gray-500">Enter your monthly debt budget to compare strategies.</p>}
    </Card>
  );
}

function PlanCol({ title, r, selected, onPick }: { title: string; r: PlanResult; selected?: boolean; onPick?: () => void }) {
  const Tag = onPick ? 'button' : 'div';
  return (
    <Tag className={`rounded border p-2 text-left ${selected ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200'}`} {...(onPick ? { onClick: onPick, 'aria-pressed': !!selected } : {})}>
      <div className="font-medium">{title}</div>
      {r.ok ? (
        <>
          <div>Debt-free {monthLabel(r.debtFreeDate)}</div>
          <div>{moneyOrDash(r.totalInterest)} interest</div>
          <div>First cleared: {firstClearedName(r) ?? '—'}{r.firstDebtClearedMonth !== null && ` (month ${r.firstDebtClearedMonth})`}</div>
        </>
      ) : r.reason === 'budget_short'
        ? <div className="text-red-700">Budget is {money(r.shortBy)} short of the minimums.</div>
        : <div className="text-red-700">Never pays off.</div>}
    </Tag>
  );
}
