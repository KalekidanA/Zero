// Memoized domain results shared by the tabs. UI never computes money itself.
import { useMemo } from 'react';
import { useApp } from '../app';
import { live } from '../domain/accounts';
import { withCurrentBalances } from '../domain/ledger';
import type { Account, Transaction } from '../domain/types';
import { today } from '../lib/date';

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
