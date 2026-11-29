// .zero export / import — PLAN.md 6. Export writes the same encrypted envelope as the vault, optionally under a
// separate transfer password. Import offers Replace or Smart Merge (by id: newer updated_at wins, tombstones are
// respected, transactions also de-duplicated by import_hash), with a preview count before applying.
import type { BaseRecord, Transaction } from '../domain/types';
import { daysBetween, today, type ISODate } from '../lib/date';
import { checkEnvelope, DecryptError, decryptJSON, encryptJSON, keyForEnvelope, type KeyMaterial } from './crypto';
import { migrate, type VaultData } from './vaultData';

export const exportFilename = (date: ISODate) => `zero-${date}.zero`;

export async function exportEnvelopeText(km: KeyMaterial, data: VaultData): Promise<string> {
  return JSON.stringify(await encryptJSON(km, data));
}

/** Decrypt + migrate a .zero file. Throws DecryptError on a wrong password or a file that isn't Zero's. */
export async function openImportFile(text: string, password: string): Promise<VaultData> {
  let env: unknown;
  try { env = JSON.parse(text); } catch { throw new DecryptError('Not a Zero data file'); }
  checkEnvelope(env);
  const km = await keyForEnvelope(password, env);
  const raw = await decryptJSON(km.key, env);
  return migrate(raw, env.schema_version);
}

export type ImportMode = 'replace' | 'merge';

export interface CollectionCounts {
  /** In the file, not on this device. */
  added: number;
  /** The file's copy is newer. */
  updated: number;
  /** The file's newer copy is a deletion. */
  deleted: number;
  /** This device's copy is newer (kept). */
  keptLocal: number;
  unchanged: number;
  /** Transactions skipped because the same import_hash is already here. */
  duplicates: number;
}

export interface ImportPreview {
  mode: ImportMode;
  accounts: CollectionCounts;
  transactions: CollectionCounts;
  rules: CollectionCounts;
  budget: CollectionCounts;
  /** Replace only: live records on this device that the file doesn't have. */
  removed: { accounts: number; transactions: number };
  /** Which profile settings win. */
  profileFrom: 'file' | 'device';
}

const zero = (): CollectionCounts => ({ added: 0, updated: 0, deleted: 0, keptLocal: 0, unchanged: 0, duplicates: 0 });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** True when `b` should replace `a`: newer updated_at, or same time and `b` is a tombstone. */
function newer(a: BaseRecord, b: BaseRecord): boolean {
  if (b.updated_at !== a.updated_at) return b.updated_at > a.updated_at;
  return !!b.deleted_at && !a.deleted_at;
}

function mergeById<T extends BaseRecord>(cur: readonly T[], inc: readonly T[], isDuplicate: (t: T) => boolean = () => false): { list: T[]; counts: CollectionCounts } {
  const counts = zero();
  const out = [...cur];
  const index = new Map(cur.map((r, i) => [r.id, i]));
  for (const r of inc) {
    const i = index.get(r.id);
    if (i === undefined) {
      if (!r.deleted_at && isDuplicate(r)) { counts.duplicates++; continue; }
      index.set(r.id, out.push(r) - 1);
      if (!r.deleted_at) counts.added++;
      continue;
    }
    const local = out[i]!;
    if (same(local, r)) counts.unchanged++;
    else if (newer(local, r)) {
      out[i] = r;
      if (r.deleted_at && !local.deleted_at) counts.deleted++;
      else counts.updated++;
    } else counts.keptLocal++;
  }
  return { list: out, counts };
}

const newerSingleton = <T extends BaseRecord>(a: T | null, b: T | null): T | null => (!a ? b : !b ? a : newer(a, b) ? b : a);
const maxIso = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b);
const liveCount = (l: readonly BaseRecord[]) => l.filter((r) => !r.deleted_at).length;

/** Smart Merge (pure). */
export function smartMerge(cur: VaultData, inc: VaultData): { data: VaultData; preview: ImportPreview } {
  const accounts = mergeById(cur.accounts, inc.accounts);
  const hashes = new Set(cur.transactions.map((t) => t.import_hash).filter(Boolean));
  const transactions = mergeById<Transaction>(cur.transactions, inc.transactions, (t) => !!t.import_hash && hashes.has(t.import_hash));
  const rules = mergeById(cur.rules, inc.rules);
  const csv = mergeById(cur.csv_mappings, inc.csv_mappings);
  const budget = mergeById(cur.budget, inc.budget);
  const profile = newerSingleton(cur.profile, inc.profile);
  return {
    data: {
      ...cur,
      profile,
      consent: newerSingleton(cur.consent, inc.consent),
      wealth: newerSingleton(cur.wealth, inc.wealth),
      accounts: accounts.list,
      transactions: transactions.list,
      rules: rules.list,
      csv_mappings: csv.list,
      budget: budget.list,
      meta: { ...cur.meta, last_export_at: maxIso(cur.meta.last_export_at, inc.meta.last_export_at) },
    },
    preview: {
      mode: 'merge', accounts: accounts.counts, transactions: transactions.counts, rules: rules.counts, budget: budget.counts,
      removed: { accounts: 0, transactions: 0 }, profileFrom: profile && profile === inc.profile && profile !== cur.profile ? 'file' : 'device',
    },
  };
}

/** Replace (pure): the file's data wins wholesale. The newer legal consent is kept so a just-accepted one isn't lost. */
export function replaceWith(cur: VaultData, inc: VaultData): { data: VaultData; preview: ImportPreview } {
  const counts = (l: readonly BaseRecord[]) => ({ ...zero(), added: liveCount(l) });
  return {
    data: {
      ...inc,
      consent: newerSingleton(cur.consent, inc.consent),
      meta: { ...inc.meta, last_export_at: maxIso(cur.meta.last_export_at, inc.meta.last_export_at) },
    },
    preview: {
      mode: 'replace', accounts: counts(inc.accounts), transactions: counts(inc.transactions), rules: counts(inc.rules), budget: counts(inc.budget),
      removed: { accounts: liveCount(cur.accounts), transactions: liveCount(cur.transactions) }, profileFrom: 'file',
    },
  };
}

export const planImport = (cur: VaultData, inc: VaultData, mode: ImportMode) => (mode === 'replace' ? replaceWith(cur, inc) : smartMerge(cur, inc));

export const BACKUP_NAG_DAYS = 7;

/** Days since the last export (or since the profile was created, if never exported). */
export function daysSinceBackup(meta: VaultData['meta'], now: Date = new Date()): number {
  const ref = meta.last_export_at ?? meta.created_at;
  const refDate = /^\d{4}-\d{2}-\d{2}/.test(ref) ? today(new Date(ref)) : today(now);
  return daysBetween(refDate, today(now));
}

/** PLAN 6: show a banner when the last export was more than 7 days ago. */
export const backupDue = (meta: VaultData['meta'], now: Date = new Date()) => daysSinceBackup(meta, now) > BACKUP_NAG_DAYS;
