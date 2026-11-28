// Net worth — PLAN.md 4: cash + investments + retirement − all debt balances, split personal / business.
// Pass accounts already re-based to current balances (ledger.withCurrentBalances).
import { accountGroup, isDebtKind } from './accounts';
import type { Account, Cents } from './types';

export interface NetWorthPart { cash: Cents; investments: Cents; debt: Cents; netWorth: Cents }
export interface NetWorth extends NetWorthPart { personal: NetWorthPart; business: NetWorthPart }

function part(accounts: readonly Account[]): NetWorthPart {
  let cash = 0, investments = 0, debt = 0;
  for (const a of accounts) {
    if (a.deleted_at) continue;
    if (isDebtKind(a.kind)) debt += a.balance_snapshot;
    else if (accountGroup(a.kind) === 'Investments') investments += a.balance_snapshot;
    else cash += a.balance_snapshot;
  }
  return { cash, investments, debt, netWorth: cash + investments - debt };
}

export function netWorth(accounts: readonly Account[]): NetWorth {
  return {
    ...part(accounts),
    personal: part(accounts.filter((a) => !a.is_business)),
    business: part(accounts.filter((a) => a.is_business)),
  };
}

/** Personal checking + savings + cash (the money the buffers and spendable cash are built from). */
export function personalLiquidCash(accounts: readonly Account[]): Cents {
  return accounts.filter((a) => !a.deleted_at && !a.is_business && accountGroup(a.kind) === 'Cash')
    .reduce((s, a) => s + a.balance_snapshot, 0);
}
