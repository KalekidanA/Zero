import { actions } from '../app';
import { softDelete, upsertRecord } from '../domain/accounts';
import { accountGroup } from '../domain/accounts';
import type { Account, Transaction } from '../domain/types';

export const saveTransactions = (txns: Transaction[]) =>
  actions.update((d) => ({ ...d, transactions: txns.reduce((list, t) => upsertRecord(list, t), d.transactions) }));
export const deleteTransaction = (id: string) =>
  actions.update((d) => ({ ...d, transactions: softDelete(d.transactions, id) }));
export const categoriesOf = (txns: Transaction[]) =>
  [...new Set(txns.map((t) => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
/** Default account for a new transaction: first personal cash account, else the first account. */
export const defaultTxnAccount = (accounts: Account[]): Account | undefined =>
  accounts.find((a) => !a.is_business && accountGroup(a.kind) === 'Cash') ?? accounts[0];
