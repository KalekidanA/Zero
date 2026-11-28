// Shared hand-checked fixture for Phase 3 tests (October 2026). Not used by the app.
import { newAccount } from './accounts';
import { newTransaction } from './ledger';
import type { Account, Transaction } from './types';

const NOW = new Date('2026-11-01T12:00:00Z');
let n = 0;
const id = () => `id-${++n}`;

export function fixture() {
  n = 0;
  const acct = (p: Partial<Account> & Pick<Account, 'kind' | 'name'>): Account =>
    ({ ...newAccount(p.kind, '2026-09-30', NOW, id()), ...p });
  const checking = acct({ kind: 'checking', name: 'Checking', balance_snapshot: 500_000 });
  const savings = acct({ kind: 'savings', name: 'Savings', balance_snapshot: 200_000 });
  const biz = acct({ kind: 'checking', name: 'Biz checking', is_business: true, balance_snapshot: 100_000 });
  const card = acct({
    kind: 'credit_card', name: 'Visa', balance_snapshot: 100_000, apr: 0.24, due_day: 20,
    min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 3_500 },
  });
  const auto = acct({ kind: 'auto_loan', name: 'Auto', balance_snapshot: 1_000_000, apr: 0.06, scheduled_payment: 30_422, due_day: 10 });
  const roth = acct({ kind: 'retirement', name: 'Roth', balance_snapshot: 500_000 });
  const accounts = [checking, savings, biz, card, auto, roth];

  const t = (p: Parameters<typeof newTransaction>[0]): Transaction => newTransaction(p, NOW, id());
  const txns: Transaction[] = [
    t({ account_id: checking.id, date: '2026-09-30', type: 'income', amount: 99_900, merchant: 'On snapshot day (already in snapshot)' }),
    t({ account_id: checking.id, date: '2026-10-01', type: 'income', amount: 300_000, merchant: 'Employer', category: 'Paycheck' }),
    t({ account_id: checking.id, date: '2026-10-15', type: 'income', amount: 300_000, merchant: 'Employer', category: 'Paycheck' }),
    t({ account_id: biz.id, date: '2026-10-05', type: 'income', amount: 250_000, merchant: 'Rideshare', is_business: true }),
    t({ account_id: card.id, date: '2026-10-03', type: 'expense', amount: 40_000, merchant: 'Grocer', category: 'Groceries', is_essential: true }),
    t({ account_id: card.id, date: '2026-10-04', type: 'expense', amount: 15_000, merchant: 'Diner', category: 'Dining' }),
    t({ account_id: card.id, date: '2026-10-06', type: 'expense', amount: -5_000, merchant: 'Diner', category: 'Dining', notes: 'refund' }),
    t({ account_id: checking.id, date: '2026-10-02', type: 'expense', amount: -120_000, merchant: 'Landlord', category: 'Rent', is_essential: true }),
    t({ account_id: card.id, date: '2026-10-05', type: 'interest_charge', amount: 2_000, merchant: 'Visa', category: 'Interest' }),
    t({ account_id: checking.id, date: '2026-10-20', type: 'transfer', amount: -50_000, transfer_account_id: card.id, merchant: 'Visa payment' }),
    t({ account_id: checking.id, date: '2026-10-10', type: 'transfer', amount: -30_422, transfer_account_id: auto.id, interest_portion: 5_000, merchant: 'Auto lender' }),
    t({ account_id: biz.id, date: '2026-10-08', type: 'expense', amount: -30_000, merchant: 'Fuel', is_business: true }),
    t({ account_id: checking.id, date: '2026-10-12', type: 'transfer', amount: -100_000, transfer_account_id: savings.id, merchant: 'To savings' }),
    t({ account_id: biz.id, date: '2026-10-15', type: 'tax_payment', amount: -80_000, merchant: 'IRS 1040-ES', is_business: true }),
    t({ account_id: checking.id, date: '2026-10-31', type: 'adjustment', amount: 1_234, merchant: 'Bank correction' }),
    t({ account_id: checking.id, date: '2026-11-02', type: 'expense', amount: -99_900, merchant: 'Next month' }),
    { ...t({ account_id: checking.id, date: '2026-10-09', type: 'expense', amount: -77_700, merchant: 'Deleted' }), deleted_at: NOW.toISOString() },
  ];
  return { accounts, txns, checking, savings, biz, card, auto, roth, NOW };
}
