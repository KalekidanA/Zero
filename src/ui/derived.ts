// Memoized domain results shared by the tabs. UI never computes money itself.
import { useMemo } from 'react';
import { useApp } from '../app';
import { live } from '../domain/accounts';
import { withCurrentBalances } from '../domain/ledger';
import type { Account, Transaction } from '../domain/types';
import { today } from '../lib/date';
import { taxVault } from '../domain/tax';
import { budgetTaxReserveMonthly, debtCapacity } from '../domain/budget';
import type { RecurringItem } from '../domain/types';

const NO_ITEMS: RecurringItem[] = [];

const NO_ACCOUNTS: Account[] = [];
const NO_TXNS: Transaction[] = [];

/** Live accounts (raw, for editing) and the same accounts re-based to today's balances (for display/math). */
export function useLedger() {
  const allAccounts = useApp((s) => s.data?.accounts ?? NO_ACCOUNTS);
  const allTxns = useApp((s) => s.data?.transactions ?? NO_TXNS);
  const asOf = today();
  return useMemo(() => {
    const raw = live(allAccounts);
    const txns = live(allTxns);
    const current = withCurrentBalances(raw, txns, asOf);
    return { raw, current, txns, asOf, byId: new Map(current.map((a) => [a.id, a])) };
  }, [allAccounts, allTxns, asOf]);
}

/** Tax vault for the profile's tax year (PLAN.md 5). */
export function useTaxVault() {
  const profile = useApp((s) => s.data?.profile ?? null);
  const { raw, txns, asOf } = useLedger();
  return useMemo(() => (profile ? taxVault({ txns, accounts: raw, profile, asOf }) : null), [profile, raw, txns, asOf]);
}

/** Live budget items and the monthly debt capacity from them (UPDATE_01 F). */
export function useBudget() {
  const profile = useApp((s) => s.data?.profile ?? null);
  const all = useApp((s) => s.data?.budget ?? NO_ITEMS);
  const { current, asOf } = useLedger();
  return useMemo(() => {
    const items = live(all);
    const tax = profile ? budgetTaxReserveMonthly(items, profile) : { amount: 0 };
    const strategy = profile?.debt_strategy_saved_at ? profile.debt_strategy : 'avalanche';
    return { items, tax, capacity: debtCapacity(items, current, tax.amount, { asOf, strategy }) };
  }, [all, profile, current, asOf]);
}
