// Demo data — PLAN.md 8: a 1099 rideshare driver + personal: checking, savings, 3 cards (one promo),
// auto loan, mortgage with escrow, Roth IRA, and ~3 months of transactions. Balances are as of the end of yesterday
// (every demo transaction is on or before then), so anything logged today moves them.
import { addDays, addMonths, makeISODate, parseISODate } from '../lib/date';
import { roundHalfEven } from '../lib/money';
import { amortizationSchedule, amortizedPayment } from './debt/amortization';
import type { Account, Cents, ISODate, Profile, Transaction, TransactionType, WealthConfig } from './types';
import { DEFAULT_SORT_KEY, DEFAULT_STARTER_BUFFER_TARGET } from './types';

export interface DemoData {
  profile: Profile;
  accounts: Account[];
  transactions: Transaction[];
  wealth: WealthConfig;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Balance of an amortizing loan after `paid` payments. */
function loanBalance(principal: Cents, apr: number, term: number, first: ISODate, paid: number): Cents {
  if (paid <= 0) return principal;
  return amortizationSchedule({ principal, apr, termMonths: term, firstPaymentDate: first })[paid - 1]!.balanceAfter;
}

/** Day `day` of the month `k` months before today's month. */
function monthDay(today: ISODate, k: number, day: number): ISODate {
  const { y, m } = parseISODate(addMonths(today, -k));
  return makeISODate(y, m, day);
}

export function buildDemoData(
  today: ISODate,
  base: Partial<Profile> = {},
  now: Date = new Date(),
  newId: () => string = () => globalThis.crypto.randomUUID(),
): DemoData {
  const ts = now.toISOString();
  const rec = { updated_at: ts };
  const acct = (p: Omit<Account, 'id' | 'updated_at' | 'snapshot_date' | 'is_business' | 'institution'> & Partial<Account>): Account =>
    ({ id: newId(), ...rec, snapshot_date: addDays(today, -1), is_business: false, institution: 'Demo Bank', ...p });

  const autoFirst = monthDay(today, 20, 10);
  const autoPrincipal = 2_800_000;
  const autoApr = 0.0749;
  const mortFirst = monthDay(today, 48, 1);
  const mortPrincipal = 24_000_000;
  const mortApr = 0.065;

  const bizChecking = acct({ name: 'Rideshare business checking', kind: 'checking', is_business: true, balance_snapshot: 214_062 });
  const checking = acct({ name: 'Personal checking', kind: 'checking', balance_snapshot: 324_018 });
  const savings = acct({ name: 'Savings', kind: 'savings', balance_snapshot: 185_000 });
  const everyday = acct({
    name: 'Everyday Visa', kind: 'credit_card', balance_snapshot: 481_237, apr: 0.2499, credit_limit: 800_000,
    statement_day: 5, due_day: 2, min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 3_500 }, planned_payment: 25_000,
  });
  const gas = acct({
    name: 'Gas Rewards card', kind: 'credit_card', is_business: true, balance_snapshot: 129_055, apr: 0.2924, credit_limit: 250_000,
    statement_day: 12, due_day: 9, min_rule: { type: 'percent', percent: 0.03, floor: 3_500 }, planned_payment: 10_000,
  });
  const promo = acct({
    name: 'Balance Transfer card', kind: 'credit_card', balance_snapshot: 360_000, apr: 0.2199, credit_limit: 500_000,
    promo_apr: 0, promo_end_date: monthDay(addMonths(today, 5), 0, 28), statement_day: 20, due_day: 17,
    min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 2_500 }, planned_payment: 30_000,
  });
  const autoPmt = amortizedPayment(autoPrincipal, autoApr, 72);
  const auto = acct({
    name: 'Auto loan', kind: 'auto_loan', balance_snapshot: loanBalance(autoPrincipal, autoApr, 72, autoFirst, 20), apr: autoApr,
    original_principal: autoPrincipal, term_months: 72, first_payment_date: autoFirst, scheduled_payment: autoPmt, due_day: 10,
  });
  const mortPmt = amortizedPayment(mortPrincipal, mortApr, 360);
  const mortgage = acct({
    name: 'Mortgage', kind: 'mortgage', balance_snapshot: loanBalance(mortPrincipal, mortApr, 360, mortFirst, 48), apr: mortApr,
    original_principal: mortPrincipal, term_months: 360, first_payment_date: mortFirst, scheduled_payment: mortPmt, escrow_monthly: 41_200, due_day: 1,
  });
  const roth = acct({ name: 'Roth IRA', kind: 'retirement', institution: 'Demo Brokerage', balance_snapshot: 1_248_000 });
  const accounts = [bizChecking, checking, savings, everyday, gas, promo, auto, mortgage, roth];

  const r = rng(20261128);
  const amt = (lo: number, hi: number) => roundHalfEven(lo + r() * (hi - lo));
  const transactions: Transaction[] = [];
  const tx = (
    a: Account, date: ISODate, amount: Cents, type: TransactionType, merchant: string, category: string,
    extra: Partial<Transaction> = {},
  ) => {
    transactions.push({
      id: newId(), ...rec, account_id: a.id, date, amount, type, merchant, category,
      is_business: a.is_business, is_essential: false, source: 'manual', ...extra,
    });
  };

  // Weekly: rideshare payouts, owner draw, gas, groceries, dining.
  for (let w = 1; w <= 13; w++) {
    const d = addDays(today, -7 * w);
    tx(bizChecking, d, amt(95_000, 135_000), 'income', 'Rideshare payout', 'Rideshare income');
    tx(bizChecking, addDays(d, 1), -80_000, 'transfer', 'Owner draw', 'Transfer', { transfer_account_id: checking.id });
    tx(gas, addDays(d, 2), amt(5_500, 8_500), 'expense', 'Fuel station', 'Vehicle: fuel', { is_business: true });
    tx(everyday, addDays(d, 3), amt(9_000, 16_000), 'expense', 'Grocery market', 'Groceries', { is_essential: true });
    if (w % 2 === 0) tx(everyday, addDays(d, 4), amt(2_500, 6_000), 'expense', 'Corner diner', 'Dining');
  }

  // Monthly, for each of the last 3 months.
  for (let k = 1; k <= 3; k++) {
    const mortRow = amortizationSchedule({ principal: mortPrincipal, apr: mortApr, termMonths: 360, firstPaymentDate: mortFirst })[48 - k]!;
    tx(checking, monthDay(today, k, 1), -mortPmt, 'transfer', 'Mortgage servicer', 'Housing: mortgage',
      { transfer_account_id: mortgage.id, interest_portion: mortRow.interest, is_essential: true });
    tx(checking, monthDay(today, k, 1), -41_200, 'expense', 'Mortgage servicer', 'Housing: escrow', { is_essential: true, notes: 'Taxes and insurance (escrow)' });
    const autoRow = amortizationSchedule({ principal: autoPrincipal, apr: autoApr, termMonths: 72, firstPaymentDate: autoFirst })[20 - k]!;
    tx(checking, monthDay(today, k, 10), -autoPmt, 'transfer', 'Auto lender', 'Auto loan',
      { transfer_account_id: auto.id, interest_portion: autoRow.interest, is_essential: true });
    tx(checking, monthDay(today, k, 2), -25_000, 'transfer', 'Everyday Visa payment', 'Card payment', { transfer_account_id: everyday.id });
    tx(bizChecking, monthDay(today, k, 9), -10_000, 'transfer', 'Gas Rewards payment', 'Card payment', { transfer_account_id: gas.id });
    tx(checking, monthDay(today, k, 17), -30_000, 'transfer', 'Balance Transfer payment', 'Card payment', { transfer_account_id: promo.id });
    tx(everyday, monthDay(today, k, 5), amt(9_500, 10_500), 'interest_charge', 'Everyday Visa', 'Interest');
    tx(gas, monthDay(today, k, 12), amt(2_900, 3_300), 'interest_charge', 'Gas Rewards card', 'Interest', { is_business: true });
    tx(checking, monthDay(today, k, 15), -20_000, 'transfer', 'To savings', 'Transfer', { transfer_account_id: savings.id });
    tx(checking, monthDay(today, k, 20), -10_000, 'transfer', 'Roth IRA contribution', 'Transfer', { transfer_account_id: roth.id });
    tx(checking, monthDay(today, k, 14), -amt(14_000, 19_000), 'expense', 'City utilities', 'Utilities', { is_essential: true });
    tx(checking, monthDay(today, k, 8), -21_500, 'expense', 'Auto insurer', 'Insurance', { is_essential: true });
    tx(bizChecking, monthDay(today, k, 22), -8_500, 'expense', 'Mobile carrier', 'Phone', { is_business: true, is_essential: true });
    tx(bizChecking, monthDay(today, k, 25), -amt(3_000, 12_000), 'expense', 'Car wash & maintenance', 'Vehicle: maintenance', { is_business: true });
    tx(savings, monthDay(today, k, 28), amt(150, 250), 'income', 'Savings interest', 'Interest income');
  }
  transactions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const profile: Profile = {
    id: base.id ?? newId(), ...rec,
    display_name: base.display_name ?? 'Demo driver',
    income_type: '1099',
    filing_status: base.filing_status ?? 'single',
    state_code: base.state_code ?? 'VA',
    statement_period: base.statement_period ?? 'monthly',
    tax_year: base.tax_year ?? parseISODate(today).y,
    essential_monthly_estimate: 320_000,
    debt_strategy: 'avalanche',
    monthly_debt_budget: 130_000,
    account_sort: DEFAULT_SORT_KEY,
  };
  const wealth: WealthConfig = { id: newId(), ...rec, starter_buffer_target: DEFAULT_STARTER_BUFFER_TARGET, starter_buffer_user_set: false, emergency_fund_months: 6, has_education_goal: false };
  return { profile, accounts, transactions, wealth };
}
