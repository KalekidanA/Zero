// Tab 1 (Phase 2 part): interest bill + current debt target. Spendable cash, tax pill and milestones come in Phases 3–4.
import { useMemo } from 'react';
import { useApp } from '../app';
import { live } from '../domain/accounts';
import { currentTarget, debtSummary } from '../domain/debt';
import type { Account } from '../domain/types';
import { today } from '../lib/date';
import { money } from './format';
import { Card } from './kit';

const NONE: Account[] = [];

export function TodayTab() {
  const all = useApp((s) => s.data?.accounts ?? NONE);
  const profile = useApp((s) => s.data?.profile ?? null);
  const accounts = useMemo(() => live(all), [all]);
  const asOf = today();
  const totals = useMemo(() => debtSummary(accounts, asOf).totals, [accounts, asOf]);
  const target = profile ? currentTarget(accounts, profile.monthly_debt_budget, profile.debt_strategy, { asOf }) : null;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-medium">Hi{profile ? `, ${profile.display_name}` : ''}</h2>
      <Card>
        <div className="text-sm text-gray-600">Current debt target</div>
        {target
          ? <p className="mt-1">Put extra money on <strong>{target.account.name}</strong>: {money(target.payment)} this month.</p>
          : <p className="mt-1 text-sm text-gray-500">Set a monthly debt budget in the Debt tab to get a target.</p>}
      </Card>
      {totals.totalDebt > 0 && (
        <Card>
          <div className="text-sm text-gray-600">Interest</div>
          <p className="mt-1">{money(totals.totalMonthlyInterest)}/month · {money(totals.totalDailyInterest)}/day</p>
        </Card>
      )}
      <p className="text-xs text-gray-500">Spendable cash, tax vault and milestones arrive in a later update.</p>
    </div>
  );
}
