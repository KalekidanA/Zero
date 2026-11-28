// PLAN.md 7 required tests: Chase-style, Capital One-style (separate debit/credit), duplicate re-import → 0 new.
import { describe, expect, it } from 'vitest';
import { categorize, defaultCategoryRules, learnRule, normalizeMerchant } from '../../domain/categorize';
import type { Account, Transaction } from '../../domain/types';
import { buildImport, categorizedTxn, detectMapping, findMapping, importHash, parseCsv, parseCsvDate, saveMapping } from './csv';

const NOW = new Date('2026-11-28T12:00:00.000Z');
let n = 0;
const newId = () => `id${++n}`;
const rules = defaultCategoryRules(NOW, newId);

const acct = (p: Partial<Account>): Account => ({
  id: 'a1', updated_at: NOW.toISOString(), name: 'X', institution: 'Chase', is_business: false, kind: 'checking',
  balance_snapshot: 0, snapshot_date: '2026-10-01', ...p,
});
const checking = acct({ id: 'chk', institution: 'Chase', kind: 'checking' });
const chaseCard = acct({ id: 'sapphire', institution: 'Chase', kind: 'credit_card', apr: 0.2499 });
const capOne = acct({ id: 'quick', institution: 'Capital One', kind: 'credit_card', apr: 0.2899 });

// Chase credit card export: purchases negative, payments positive.
const CHASE_CARD = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
11/03/2026,11/04/2026,KROGER #123,Groceries,Sale,-54.21,
11/05/2026,11/06/2026,NETFLIX.COM,Entertainment,Sale,-15.49,
11/05/2026,11/06/2026,NETFLIX.COM,Entertainment,Sale,-15.49,
11/10/2026,11/10/2026,Payment Thank You-Mobile,,Payment,250.00,
11/12/2026,11/12/2026,AMAZON MKTPL RETURN,Shopping,Return,12.00,
11/14/2026,11/14/2026,PURCHASE INTEREST CHARGE,Fees & Adjustments,Fee,-31.07,
bad date,,Something,,Sale,-1.00,
`;

// Chase checking export: Details column first, trailing comma.
const CHASE_CHECKING = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,11/02/2026,"SHELL OIL 5741, ARLINGTON VA",-42.10,DEBIT_CARD,1957.90,,
CREDIT,11/07/2026,ACME PAYROLL DIRECT DEP,2100.00,ACH_CREDIT,4057.90,,
DEBIT,11/09/2026,CHASE CREDIT CRD AUTOPAY,-250.00,ACH_DEBIT,3807.90,,
`;

// Capital One card export: separate Debit and Credit columns, ISO dates.
const CAPITAL_ONE = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-11-01,2026-11-02,1234,TRADER JOE S #555,Grocery,63.40,
2026-11-04,2026-11-05,1234,CAPITAL ONE MOBILE PYMT,Payment/Credit,,300.00
2026-11-06,2026-11-07,1234,SUNOCO 0042,Gas/Automotive,38.00,
2026-11-08,2026-11-09,1234,TARGET 00012,Merchandise,,20.00
`;

const signOf = (t: Transaction) => Math.sign(t.amount);

describe('csv parsing helpers', () => {
  it('dates: US and ISO formats, rejects impossible dates', () => {
    expect(parseCsvDate('11/03/2026')).toBe('2026-11-03');
    expect(parseCsvDate('1/5/26')).toBe('2026-01-05');
    expect(parseCsvDate('2026-02-28')).toBe('2026-02-28');
    expect(parseCsvDate('02/30/2026')).toBeNull();
    expect(parseCsvDate('bad date')).toBeNull();
  });

  it('auto-detects single-amount and debit/credit layouts', () => {
    expect(detectMapping(parseCsv(CHASE_CARD).headers)).toEqual({ date_col: 'Transaction Date', description_col: 'Description', amount_col: 'Amount', charges_positive: false });
    expect(detectMapping(parseCsv(CHASE_CHECKING).headers)).toMatchObject({ date_col: 'Posting Date', description_col: 'Description', amount_col: 'Amount' });
    expect(detectMapping(parseCsv(CAPITAL_ONE).headers)).toEqual({ date_col: 'Transaction Date', description_col: 'Description', debit_col: 'Debit', credit_col: 'Credit', charges_positive: false });
    expect(detectMapping(['Foo', 'Bar'])).toBeNull();
  });

  it('import_hash = sha256(account|date|amount|normalized merchant|occurrence)', async () => {
    const h = await importHash('a', '2026-11-01', -100, 'Shell  Oil!', 0);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await importHash('a', '2026-11-01', -100, 'shell oil', 0)).toBe(h);
    expect(await importHash('a', '2026-11-01', -100, 'shell oil', 1)).not.toBe(h);
    expect(normalizeMerchant('  TRADER JOE\'S #555 ')).toBe('trader joe s 555');
  });
});

describe('Chase-style file', () => {
  it('credit card: purchases raise the card balance, payment is not income, interest is interest', async () => {
    const csv = parseCsv(CHASE_CARD);
    const plan = await buildImport({ csv, map: detectMapping(csv.headers)!, account: chaseCard, rules, existing: [], now: NOW, newId });
    expect(plan.counts).toEqual({ new: 6, duplicate: 0, skipped: 1 });
    const t = plan.rows.filter((r) => r.txn).map((r) => r.txn!);
    expect(t[0]).toMatchObject({ date: '2026-11-03', amount: 5421, type: 'expense', category: 'Groceries', is_essential: true, source: 'csv_import', account_id: 'sapphire' });
    // Two identical Netflix rows are both kept (occurrence index differs).
    expect(t[1]!.import_hash).not.toBe(t[2]!.import_hash);
    expect(t[1]).toMatchObject({ amount: 1549, category: 'Subscriptions' });
    expect(t[3]).toMatchObject({ amount: -25000, type: 'adjustment', category: 'Card payment' });
    expect(t[4]).toMatchObject({ amount: -1200, type: 'expense', category: 'Shopping' }); // refund = negative expense
    expect(t[5]).toMatchObject({ amount: 3107, type: 'interest_charge', category: 'Interest' });
    expect(plan.rows[6]).toMatchObject({ line: 8, status: 'skipped', reason: 'No valid date' });
  });

  it('checking: withdrawals lower the balance, deposits are income, autopay is a transfer-like adjustment', async () => {
    const csv = parseCsv(CHASE_CHECKING);
    const plan = await buildImport({ csv, map: detectMapping(csv.headers)!, account: checking, rules, existing: [], now: NOW, newId });
    expect(plan.counts).toEqual({ new: 3, duplicate: 0, skipped: 0 });
    const [gas, pay, auto] = plan.rows.map((r) => r.txn!);
    expect(gas).toMatchObject({ merchant: 'SHELL OIL 5741, ARLINGTON VA', amount: -4210, type: 'expense', category: 'Vehicle: fuel' });
    expect(pay).toMatchObject({ amount: 210000, type: 'income', category: 'Income' });
    expect(auto).toMatchObject({ amount: -25000, type: 'adjustment', category: 'Card payment' });
  });

  it('"charges are positive in this file" flips the sign', async () => {
    // Same file with every sign flipped must produce the same transactions.
    const flipped = CHASE_CARD.replace(/,(-?)(\d+\.\d\d),$/gm, (_m, neg: string, v: string) => `,${neg ? '' : '-'}${v},`);
    const csv = parseCsv(flipped);
    const plan = await buildImport({ csv, map: { ...detectMapping(csv.headers)!, charges_positive: true }, account: chaseCard, rules, existing: [], now: NOW, newId });
    const orig = await buildImport({ csv: parseCsv(CHASE_CARD), map: detectMapping(csv.headers)!, account: chaseCard, rules, existing: [], now: NOW, newId });
    expect(flipped).toContain(',54.21,');
    expect(plan.rows.map((r) => r.txn?.amount)).toEqual(orig.rows.map((r) => r.txn?.amount));
  });
});

describe('Capital One-style file (separate debit and credit columns)', () => {
  it('debit = charge, credit = payment/refund', async () => {
    const csv = parseCsv(CAPITAL_ONE);
    const plan = await buildImport({ csv, map: detectMapping(csv.headers)!, account: capOne, rules, existing: [], now: NOW, newId });
    expect(plan.counts).toEqual({ new: 4, duplicate: 0, skipped: 0 });
    const t = plan.rows.map((r) => r.txn!);
    expect(t.map(signOf)).toEqual([1, -1, 1, -1]);
    expect(t[0]).toMatchObject({ amount: 6340, type: 'expense', category: 'Groceries' });
    expect(t[1]).toMatchObject({ amount: -30000, type: 'adjustment', category: 'Card payment' });
    expect(t[2]).toMatchObject({ amount: 3800, category: 'Vehicle: fuel' });
    expect(t[3]).toMatchObject({ amount: -2000, type: 'expense', category: 'Shopping' });
  });
});

describe('re-import', () => {
  it('importing the same file again adds 0 rows (even after one was deleted)', async () => {
    for (const [text, account] of [[CHASE_CARD, chaseCard], [CAPITAL_ONE, capOne], [CHASE_CHECKING, checking]] as const) {
      const csv = parseCsv(text);
      const map = detectMapping(csv.headers)!;
      const first = await buildImport({ csv, map, account, rules, existing: [], now: NOW, newId });
      const saved = first.rows.filter((r) => r.status === 'new').map((r) => r.txn!);
      saved[0] = { ...saved[0]!, deleted_at: NOW.toISOString() };
      const again = await buildImport({ csv: parseCsv(text), map, account, rules, existing: saved, now: NOW, newId });
      expect(again.counts.new).toBe(0);
      expect(again.counts.duplicate).toBe(saved.length);
    }
  });

  it('an overlapping export only adds the rows not seen before', async () => {
    const csv = parseCsv(CAPITAL_ONE);
    const map = detectMapping(csv.headers)!;
    const first = await buildImport({ csv: { ...csv, rows: csv.rows.slice(0, 2) }, map, account: capOne, rules, existing: [], now: NOW, newId });
    const again = await buildImport({ csv, map, account: capOne, rules, existing: first.rows.map((r) => r.txn!), now: NOW, newId });
    expect(again.counts).toEqual({ new: 2, duplicate: 2, skipped: 0 });
  });
});

describe('rules and saved mappings', () => {
  it('a category the user changes is remembered as a rule', () => {
    const learned = learnRule(rules, 'CORNER DINER #2', 'Dining', NOW, newId);
    expect(learned.length).toBe(rules.length + 1);
    expect(categorize('Corner Diner #2', learned)?.category).toBe('Dining');
    expect(learnRule(learned, 'CORNER DINER #2', 'Dining', NOW, newId)).toBe(learned); // no change
    const changed = learnRule(learned, 'corner diner 2', 'Restaurants', NOW, newId);
    expect(changed.length).toBe(learned.length);
    expect(categorize('Corner Diner #2', changed)?.category).toBe('Restaurants');
    // Deleted rules don't match.
    expect(categorize('Kroger', rules.map((r) => ({ ...r, deleted_at: 'x' })))).toBeNull();
  });

  it('explicit category re-derives the type', () => {
    const base = { id: 't', updated_at: 'x', account_id: 'chk', date: '2026-11-01', amount: -5000, type: 'expense', merchant: 'Venmo', category: '', is_business: false, is_essential: false, source: 'csv_import' } as Transaction;
    expect(categorizedTxn(base, checking, rules, 'Transfer').type).toBe('adjustment');
    expect(categorizedTxn(base, checking, rules, 'Dining').type).toBe('expense');
  });

  it('mappings are saved per institution + header row', () => {
    const csv = parseCsv(CAPITAL_ONE);
    const map = detectMapping(csv.headers)!;
    const saved = saveMapping([], 'Capital One', csv.headers, map, NOW, newId);
    expect(findMapping(saved, 'capital one', csv.headers)).toMatchObject({ debit_col: 'Debit', credit_col: 'Credit' });
    expect(findMapping(saved, 'Chase', csv.headers)).toBeUndefined();
    const updated = saveMapping(saved, 'Capital One', csv.headers, { ...map, description_col: 'Category' }, NOW, newId);
    expect(updated).toHaveLength(1);
    expect(updated[0]!.description_col).toBe('Category');
  });
});
