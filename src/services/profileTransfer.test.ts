// PLAN.md 6: .zero export/import (Replace / Smart Merge), migrations on import, backup nag.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createStore as idbStore } from 'idb-keyval';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Account, RecurringItem, Transaction } from '../domain/types';
import { DecryptError, encryptJSON, newKeyMaterial } from './crypto';
import { backupDue, daysSinceBackup, openImportFile, planImport, replaceWith, smartMerge } from './profileTransfer';
import { createAppStore } from './store';
import { Vault } from './vault';
import { emptyVaultData, type VaultData } from './vaultData';

const ITER = 1000;
let dbn = 0;
const device = () => new Vault(idbStore(`zero-xfer-${++dbn}`, 'kv'), ITER);

const T0 = '2026-11-01T00:00:00.000Z', T1 = '2026-11-10T00:00:00.000Z', T2 = '2026-11-20T00:00:00.000Z';
const acct = (id: string, updated_at = T0, p: Partial<Account> = {}): Account => ({
  id, updated_at, name: id, institution: 'Bank', is_business: false, kind: 'checking', balance_snapshot: 100_00, snapshot_date: '2026-11-01', ...p,
});
const txn = (id: string, updated_at = T0, p: Partial<Transaction> = {}): Transaction => ({
  id, updated_at, account_id: 'a', date: '2026-11-02', amount: -500, type: 'expense', merchant: 'm', category: 'c',
  is_business: false, is_essential: false, source: 'manual', ...p,
});
const data = (p: Partial<VaultData>): VaultData => ({ ...emptyVaultData(new Date(T0)), rules: [], ...p });

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

describe('round trip phone ↔ laptop', () => {
  it('export on one device, import (Replace) into a new profile on another, then Smart Merge changes back', async () => {
    // Phone
    const phoneDb = idbStore(`zero-xfer-${++dbn}`, 'kv');
    const phone = createAppStore(new Vault(phoneDb, ITER), { debounceMs: 1 });
    await phone.actions.createProfile('Me', 'phone pass');
    phone.actions.update((d) => ({ ...d, accounts: [acct('a')], transactions: [txn('t1')] }));
    await phone.actions.flush();
    const file = await phone.actions.exportBackup(undefined, new Date('2026-11-28T15:00:00Z'));
    expect(file.filename).toMatch(/^zero-2026-11-2\d\.zero$/);
    expect(JSON.parse(file.text)).toMatchObject({ app: 'zero', schema_version: 4, kdf: 'pbkdf2-sha256' });
    expect(phone.store.getState().data!.meta.last_export_at).toBe('2026-11-28T15:00:00.000Z');

    // Laptop: new profile with a different passphrase; the file opens with the phone's passphrase.
    const laptop = createAppStore(device(), { debounceMs: 1 });
    await laptop.actions.createProfile('Me', 'laptop pass');
    await expect(openImportFile(file.text, 'laptop pass')).rejects.toBeInstanceOf(DecryptError);
    const incoming = await openImportFile(file.text, 'phone pass');
    const { data: replaced, preview } = planImport(laptop.store.getState().data!, incoming, 'replace');
    expect(preview).toMatchObject({ mode: 'replace', accounts: { added: 1 }, transactions: { added: 1 }, removed: { accounts: 0, transactions: 0 } });
    laptop.actions.update(() => replaced);
    await laptop.actions.flush();
    expect(laptop.store.getState().data!.transactions).toEqual(phone.store.getState().data!.transactions);

    // Laptop adds a transaction and edits the account; export with a transfer password.
    laptop.actions.update((d) => ({ ...d, accounts: [{ ...d.accounts[0]!, name: 'Renamed', updated_at: T2 }], transactions: [...d.transactions, txn('t2', T1)] }));
    const back = await laptop.actions.exportBackup('transfer pw');
    await expect(openImportFile(back.text, 'laptop pass')).rejects.toBeInstanceOf(DecryptError);
    const fromLaptop = await openImportFile(back.text, 'transfer pw');
    const merged = planImport(phone.store.getState().data!, fromLaptop, 'merge');
    expect(merged.preview.accounts).toMatchObject({ updated: 1, added: 0 });
    expect(merged.preview.transactions).toMatchObject({ added: 1, unchanged: 1 });
    phone.actions.update(() => merged.data);
    await phone.actions.flush();

    // Phone "reloads": merged data survives.
    const reopened = createAppStore(new Vault(phoneDb, ITER));
    await reopened.actions.unlock(phone.store.getState().profileId!, 'phone pass');
    const d = reopened.store.getState().data!;
    expect(d.accounts[0]!.name).toBe('Renamed');
    expect(d.transactions.map((t) => t.id).sort()).toEqual(['t1', 't2']);
  });

  it('a garbage file is refused', async () => {
    await expect(openImportFile('not json', 'x')).rejects.toThrow(/Not a Zero data file/);
    await expect(openImportFile('{"app":"other"}', 'x')).rejects.toThrow(/Not a Zero data file/);
  });
});

describe('Smart Merge', () => {
  it('by id: newer updated_at wins either way; equal records are unchanged', () => {
    const cur = data({ accounts: [acct('a', T1, { name: 'local newer' }), acct('b', T0, { name: 'old' }), acct('c')] });
    const inc = data({ accounts: [acct('a', T0, { name: 'file older' }), acct('b', T1, { name: 'file newer' }), acct('c'), acct('d')] });
    const { data: out, preview } = smartMerge(cur, inc);
    expect(out.accounts.map((a) => a.name)).toEqual(['local newer', 'file newer', 'c', 'd']);
    expect(preview.accounts).toMatchObject({ added: 1, updated: 1, keptLocal: 1, unchanged: 1, deleted: 0 });
  });

  it('tombstones are respected: a newer deletion wins, an older one does not resurrect or delete', () => {
    const cur = data({ transactions: [txn('x', T0), txn('y', T2, { deleted_at: T2 }), txn('z', T0)] });
    const inc = data({ transactions: [txn('x', T1, { deleted_at: T1 }), txn('y', T1, { notes: 'edited earlier' }), txn('z', T0, { deleted_at: T0 })] });
    const { data: out, preview } = smartMerge(cur, inc);
    const byId = Object.fromEntries(out.transactions.map((t) => [t.id, t]));
    expect(byId.x!.deleted_at).toBe(T1); // file's newer delete applied
    expect(byId.y!.deleted_at).toBe(T2); // local delete is newer: stays deleted
    expect(byId.z!.deleted_at).toBe(T0); // same time: the tombstone wins
    expect(preview.transactions).toMatchObject({ deleted: 2, keptLocal: 1 });
  });

  it('transactions are also de-duplicated by import_hash (same CSV imported on both devices)', () => {
    const cur = data({ transactions: [txn('p1', T0, { import_hash: 'h1', source: 'csv_import' })] });
    const inc = data({ transactions: [txn('l1', T0, { import_hash: 'h1', source: 'csv_import' }), txn('l2', T0, { import_hash: 'h2', source: 'csv_import' })] });
    const { data: out, preview } = smartMerge(cur, inc);
    expect(out.transactions.map((t) => t.id)).toEqual(['p1', 'l2']);
    expect(preview.transactions).toMatchObject({ added: 1, duplicates: 1 });
  });

  it('profile / wealth: newer wins; last_export_at keeps the later time', () => {
    const prof = (updated_at: string, name: string) => ({ id: 'p', updated_at, display_name: name, income_type: 'w2', filing_status: 'single', state_code: 'VA', statement_period: 'monthly', tax_year: 2026, debt_strategy: 'avalanche' }) as const;
    const cur = data({ profile: { ...prof(T0, 'old') }, meta: { created_at: T0, last_export_at: T2 } });
    const inc = data({ profile: { ...prof(T1, 'new') }, meta: { created_at: T0, last_export_at: T1 } });
    const { data: out, preview } = smartMerge(cur, inc);
    expect(out.profile!.display_name).toBe('new');
    expect(preview.profileFrom).toBe('file');
    expect(out.meta.last_export_at).toBe(T2);
  });
});

describe('Smart Merge — budget items (UPDATE_01 F1)', () => {
  const item = (id: string, updated_at = T0, p: Partial<RecurringItem> = {}): RecurringItem => ({
    id, updated_at, name: id, kind: 'expense', amount: 120_000, frequency: 'monthly', anchor_date: '2026-11-01',
    category: 'Housing', is_essential: true, is_business: false, active: true, ...p,
  });
  it('adds new items, newer copy wins, tombstones respected', () => {
    const cur = data({ budget: [item('rent'), item('phone', T2, { amount: 9_000 })] });
    const inc = data({ budget: [item('rent', T1, { amount: 130_000 }), item('phone', T1, { amount: 8_000 }), item('pay', T0, { kind: 'income' }), item('gym', T1, { deleted_at: T1 })] });
    const { data: out, preview } = smartMerge(cur, inc);
    expect(out.budget.find((b) => b.id === 'rent')!.amount).toBe(130_000);
    expect(out.budget.find((b) => b.id === 'phone')!.amount).toBe(9_000);
    expect(out.budget.map((b) => b.id)).toEqual(['rent', 'phone', 'pay', 'gym']);
    expect(preview.budget).toMatchObject({ added: 1, updated: 1, keptLocal: 1 });
  });
  it('a v3 file gains an empty budget on import', async () => {
    const km = await newKeyMaterial('pw', ITER);
    const v3 = { ...emptyVaultData(new Date(T0)), schema_version: 3 } as Partial<VaultData>;
    delete v3.budget;
    const out = await openImportFile(JSON.stringify(await encryptJSON(km, v3, 3)), 'pw');
    expect(out.budget).toEqual([]);
  });
});

describe('Replace', () => {
  it('file wins wholesale; preview counts what is removed; newer consent kept', () => {
    const cur = data({ accounts: [acct('a'), acct('b', T0, { deleted_at: T0 })], transactions: [txn('t')], consent: { id: 'c', updated_at: T2, terms_version: '1', accepted_at: T2 } });
    const inc = data({ accounts: [acct('z')], consent: { id: 'c0', updated_at: T0, terms_version: '1', accepted_at: T0 } });
    const { data: out, preview } = replaceWith(cur, inc);
    expect(out.accounts.map((a) => a.id)).toEqual(['z']);
    expect(out.transactions).toEqual([]);
    expect(out.consent!.accepted_at).toBe(T2);
    expect(preview.removed).toEqual({ accounts: 1, transactions: 1 });
  });
});

describe('migrations on import', () => {
  it('a schema-1 file gains rules and csv_mappings', async () => {
    const km = await newKeyMaterial('pw', ITER);
    const v1 = { schema_version: 1, profile: null, consent: null, accounts: [acct('a')], transactions: [], wealth: null, meta: { created_at: T0 } };
    const text = JSON.stringify(await encryptJSON(km, v1, 1));
    const out = await openImportFile(text, 'pw');
    expect(out.schema_version).toBe(4);
    expect(out.csv_mappings).toEqual([]);
    expect(out.rules.length).toBeGreaterThan(0);
    expect(out.accounts).toEqual([acct('a')]);
  });

  it('a file from a newer app version is refused', async () => {
    const km = await newKeyMaterial('pw', ITER);
    const text = JSON.stringify(await encryptJSON(km, {}, 99));
    await expect(openImportFile(text, 'pw')).rejects.toThrow(/newer version/);
  });
});

describe('backup nag', () => {
  const now = new Date(2026, 10, 28, 12);
  it('due more than 7 days after the last export (or creation if never exported)', () => {
    expect(backupDue({ created_at: new Date(2026, 10, 27).toISOString() }, now)).toBe(false);
    expect(backupDue({ created_at: new Date(2026, 9, 1).toISOString() }, now)).toBe(true);
    expect(backupDue({ created_at: new Date(2026, 9, 1).toISOString(), last_export_at: new Date(2026, 10, 21, 12).toISOString() }, now)).toBe(false);
    expect(backupDue({ created_at: new Date(2026, 9, 1).toISOString(), last_export_at: new Date(2026, 10, 20, 12).toISOString() }, now)).toBe(true);
    expect(daysSinceBackup({ created_at: new Date(2026, 10, 20, 12).toISOString() }, now)).toBe(8);
  });
});
