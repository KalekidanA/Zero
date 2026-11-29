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

export interface BalanceSheet {
  cash: Cents;
  investments: Cents;
  retirement: Cents;
  totalAssets: Cents;
  liabilities: { id: string; name: string; balance: Cents }[];
  totalLiabilities: Cents;
  netWorth: Cents;
}

/** Assets (cash, investments, retirement) vs liabilities (each debt) — UPDATE_01 B5. Current balances. */
export function balanceSheet(accounts: readonly Account[]): BalanceSheet {
  let cash = 0, investments = 0, retirement = 0;
  const liabilities: BalanceSheet['liabilities'] = [];
  for (const a of accounts) {
    if (a.deleted_at) continue;
    if (isDebtKind(a.kind)) { if (a.balance_snapshot !== 0) liabilities.push({ id: a.id, name: a.name, balance: a.balance_snapshot }); }
    else if (a.kind === 'retirement') retirement += a.balance_snapshot;
    else if (a.kind === 'investment') investments += a.balance_snapshot;
    else cash += a.balance_snapshot;
  }
  const totalAssets = cash + investments + retirement;
  const totalLiabilities = liabilities.reduce((s, l) => s + l.balance, 0);
  return { cash, investments, retirement, totalAssets, liabilities, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}

/** Starter emergency fund progress: personal liquid cash toward the target (progress capped at 1). */
export function starterFundProgress(accounts: readonly Account[], target: Cents): { current: Cents; target: Cents; progress: number } {
  const current = personalLiquidCash(accounts);
  return { current, target, progress: target <= 0 ? 1 : Math.max(0, Math.min(1, current / target)) };
}
