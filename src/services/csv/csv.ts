// CSV import — PLAN.md 7. Parse with papaparse, auto-detect columns by header keywords (manual mapping as
// fallback), normalize signs, auto-categorize, hash each row so a re-import adds nothing.
import Papa from 'papaparse';
import { isDebtKind } from '../../domain/accounts';
import { categorize, importedType, normalizeMerchant } from '../../domain/categorize';
import { valueSign } from '../../domain/ledger';
import type { Account, CategoryRule, Cents, CsvMapping, ISODate, Transaction } from '../../domain/types';
import { daysInMonth, makeISODate } from '../../lib/date';
import { parseDollars } from '../../lib/money';

export interface ParsedCsv { headers: string[]; rows: string[][] }

export function parseCsv(text: string): ParsedCsv {
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
  const [head, ...rows] = res.data;
  if (!head) return { headers: [], rows: [] };
  return { headers: head.map((h) => h.trim()), rows };
}

export const headerSignature = (headers: readonly string[]) => headers.map((h) => h.trim().toLowerCase()).join('|');

/** The column part of a saved mapping. */
export type ColumnMap = Pick<CsvMapping, 'date_col' | 'description_col' | 'amount_col' | 'debit_col' | 'credit_col' | 'charges_positive'>;

const pick = (headers: readonly string[], patterns: readonly RegExp[], not: readonly string[] = []) => {
  for (const p of patterns) {
    const h = headers.find((x) => p.test(x.toLowerCase()) && !not.includes(x));
    if (h) return h;
  }
  return undefined;
};

/** Guess the mapping from header keywords. Null when date, description or an amount can't be found. */
export function detectMapping(headers: readonly string[]): ColumnMap | null {
  const date = pick(headers, [/^trans(action)?\.? ?date$/, /^date$/, /transaction date/, /^(post(ed|ing)?) ?date$/, /date/]);
  const desc = pick(headers, [/^description$/, /description/, /merchant/, /payee/, /^name$/, /memo/, /details/]);
  const amount = pick(headers, [/^amount$/, /amount/]);
  const debit = pick(headers, [/^debit$/, /debit/, /withdrawal/, /charge/], amount ? [amount] : []);
  const credit = pick(headers, [/^credit$/, /^credit(s)?\b/, /deposit/, /payment/], amount ? [amount] : []);
  if (!date || !desc) return null;
  if (amount) return { date_col: date, description_col: desc, amount_col: amount, charges_positive: false };
  if (debit && credit && debit !== credit) return { date_col: date, description_col: desc, debit_col: debit, credit_col: credit, charges_positive: false };
  return null;
}

/** 'YYYY-MM-DD', 'M/D/YYYY', 'M/D/YY', 'M-D-YYYY' (US order). Null if not a real date. */
export function parseCsvDate(s: string): ISODate | null {
  const t = s.trim().slice(0, 10).trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) { y = +r[1]!; m = +r[2]!; d = +r[3]!; } else {
    r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(s.trim().split(/\s/)[0] ?? '');
    if (!r) return null;
    m = +r[1]!; d = +r[2]!; y = r[3]!.length === 2 ? 2000 + +r[3]! : +r[3]!;
  }
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return makeISODate(y, m, d);
}

/** Money change from the user's side for one row: − = money out (charge/withdrawal), + = money in. */
export function rowValue(row: Record<string, string>, map: ColumnMap): Cents | null {
  if (map.amount_col) {
    const v = parseDollars(row[map.amount_col] ?? '');
    if (v === null) return null;
    return map.charges_positive ? -v : v;
  }
  const raw = (c?: string) => (c ? (row[c] ?? '').trim() : '');
  const dr = raw(map.debit_col), cr = raw(map.credit_col);
  if (!dr && !cr) return null;
  const debit = dr ? parseDollars(dr) : 0, credit = cr ? parseDollars(cr) : 0;
  if (debit === null || credit === null) return null;
  return credit - Math.abs(debit);
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** PLAN 7: sha256(account_id + date + amount + normalizedMerchant + occurrenceIndexWithinFileForThatKey). */
export function importHash(accountId: string, date: ISODate, amount: Cents, merchant: string, occurrence: number): Promise<string> {
  return sha256Hex([accountId, date, amount, normalizeMerchant(merchant), occurrence].join('|'));
}

export type RowStatus = 'new' | 'duplicate' | 'skipped';
export interface ImportRow { line: number; status: RowStatus; reason?: string; txn?: Transaction }
export interface ImportCounts { new: number; duplicate: number; skipped: number }
export interface CsvImportPlan { rows: ImportRow[]; counts: ImportCounts }

export interface BuildImportInput {
  csv: ParsedCsv;
  map: ColumnMap;
  account: Account;
  rules: readonly CategoryRule[];
  /** All stored transactions, deleted ones included (a deleted import stays deleted). */
  existing: readonly Transaction[];
  now?: Date;
  newId?: () => string;
}

/** Turn file rows into transactions for `account` and mark each new / duplicate / skipped. */
export async function buildImport(p: BuildImportInput): Promise<CsvImportPlan> {
  const now = p.now ?? new Date();
  const newId = p.newId ?? (() => globalThis.crypto.randomUUID());
  const known = new Set(p.existing.map((t) => t.import_hash).filter(Boolean));
  const occurrences = new Map<string, number>();
  const rows: ImportRow[] = [];
  for (let i = 0; i < p.csv.rows.length; i++) {
    const cells = p.csv.rows[i]!;
    const line = i + 2; // 1-based, after the header
    const row = Object.fromEntries(p.csv.headers.map((h, j) => [h, cells[j] ?? '']));
    const date = parseCsvDate(row[p.map.date_col] ?? '');
    if (!date) { rows.push({ line, status: 'skipped', reason: 'No valid date' }); continue; }
    const value = rowValue(row, p.map);
    if (value === null) { rows.push({ line, status: 'skipped', reason: 'No valid amount' }); continue; }
    if (value === 0) { rows.push({ line, status: 'skipped', reason: 'Amount is $0' }); continue; }
    const merchant = (row[p.map.description_col] ?? '').trim().replace(/\s+/g, ' ');
    const amount = value * valueSign(p.account.kind);
    const key = [date, amount, normalizeMerchant(merchant)].join('|');
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    const hash = await importHash(p.account.id, date, amount, merchant, occurrence);
    const txn = categorizedTxn({
      id: newId(), updated_at: now.toISOString(), account_id: p.account.id, date, amount, type: 'expense',
      merchant, category: '', is_business: p.account.is_business, is_essential: false, source: 'csv_import', import_hash: hash,
    }, p.account, p.rules);
    rows.push({ line, status: known.has(hash) ? 'duplicate' : 'new', txn });
    known.add(hash);
  }
  const counts = { new: 0, duplicate: 0, skipped: 0 };
  for (const r of rows) counts[r.status]++;
  return { rows, counts };
}

/** Apply rules (or an explicit category) and derive type + essential flag. */
export function categorizedTxn(t: Transaction, account: Account, rules: readonly CategoryRule[], category?: string): Transaction {
  const value = t.amount * valueSign(account.kind);
  const rule = category === undefined ? categorize(t.merchant, rules) : null;
  const cat = category ?? rule?.category ?? (value > 0 && !isDebtKind(account.kind) ? 'Income' : 'Uncategorized');
  const is_essential = category === undefined ? (rule?.is_essential ?? false) : (rules.find((r) => !r.deleted_at && r.category === cat)?.is_essential ?? t.is_essential);
  return { ...t, category: cat, type: importedType(value, cat, account.kind), is_essential };
}

/** Saved mapping for this institution + header row, if any. */
export function findMapping(mappings: readonly CsvMapping[], institution: string, headers: readonly string[]): CsvMapping | undefined {
  const sig = headerSignature(headers);
  const inst = institution.trim().toLowerCase();
  return mappings.find((m) => !m.deleted_at && m.header_signature === sig && m.institution.trim().toLowerCase() === inst);
}

/** Insert or update the saved mapping for this institution + header row. */
export function saveMapping(mappings: CsvMapping[], institution: string, headers: readonly string[], map: ColumnMap, now: Date = new Date(), newId: () => string = () => globalThis.crypto.randomUUID()): CsvMapping[] {
  const existing = findMapping(mappings, institution, headers);
  const rec: CsvMapping = {
    id: existing?.id ?? newId(), updated_at: now.toISOString(), institution: institution.trim(), header_signature: headerSignature(headers),
    date_col: map.date_col, description_col: map.description_col, charges_positive: map.charges_positive,
    ...(map.amount_col ? { amount_col: map.amount_col } : { debit_col: map.debit_col, credit_col: map.credit_col }),
  };
  return existing ? mappings.map((m) => (m.id === existing.id ? rec : m)) : [...mappings, rec];
}

/** The row's money change from the user's side (− out, + in), for display. */
export const userSideValue = (t: Pick<Transaction, 'amount'>, account: Pick<Account, 'kind'>): Cents => t.amount * valueSign(account.kind);

/** Key a saved mapping by institution, falling back to the account name. */
export const mappingInstitution = (a: Pick<Account, 'institution' | 'name'>) => a.institution.trim() || a.name.trim();
