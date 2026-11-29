// PLAN.md 6.1 required persistence tests (fake-indexeddb).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createStore as idbStore, get } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, RecurringItem } from '../domain/types';
import { attachLifecycle, createAppStore } from './store';
import { DecryptError } from './crypto';
import { blobKey, Vault } from './vault';
import { migrate } from './vaultData';

const ITER = 1000; // fast KDF for tests; the 600k default is covered in crypto.test.ts
let dbn = 0;
function freshVault() {
  // A new database per test; a fresh `Vault` on the same store simulates a page reload.
  const store = idbStore(`zero-test-${++dbn}`, 'kv');
  return { store, vault: () => new Vault(store, ITER) };
}

const card: Account = {
  id: 'c1', updated_at: '2026-11-01T00:00:00.000Z', name: 'Visa', institution: 'Bank', is_business: false,
  kind: 'credit_card', balance_snapshot: 512_345, snapshot_date: '2026-11-01', apr: 0.2499, credit_limit: 1_000_000,
  min_rule: { type: 'percent_plus_interest', percent: 0.01, floor: 2_500 },
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('persistence (6.1)', () => {
  it('save → new store instance → load gives identical data', async () => {
    const { vault } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 10 });
    await a.actions.init();
    await a.actions.createProfile('Me', 'pass phrase');
    a.actions.update((d) => ({ ...d, accounts: [card], profile: null, consent: { id: 'l', updated_at: 'x', terms_version: '1', accepted_at: 'x' } }));
    await a.actions.flush();
    const saved = a.store.getState().data;
    const id = a.store.getState().profileId!;
    expect(a.store.getState().saveStatus).toBe('saved');

    // "Reload": brand-new vault + store, nothing shared in memory.
    const b = createAppStore(vault());
    await b.actions.init();
    expect(b.store.getState().profiles.map((p) => p.display_name)).toEqual(['Me']);
    expect(b.store.getState().data).toBeNull(); // never renders an empty store over saved data
    await b.actions.unlock(id, 'pass phrase');
    expect(b.store.getState().data).toEqual(saved);
    expect(b.store.getState().data!.accounts[0]).toEqual(card);
  });

  it('budget items and the debt-budget source survive a reload (UPDATE_01 F)', async () => {
    const { vault } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 10 });
    await a.actions.createProfile('Me', 'pass phrase');
    const id = a.store.getState().profileId!;
    const item: RecurringItem = {
      id: 'pay', updated_at: '2026-11-01T00:00:00.000Z', name: 'Paycheck', kind: 'income', amount: 200_000, frequency: 'biweekly',
      anchor_date: '2026-11-20', category: 'Salary', is_essential: false, is_business: false, active: true,
    };
    a.actions.update((d) => ({ ...d, budget: [item] }));
    await a.actions.flush();
    const b = createAppStore(vault());
    await b.actions.init();
    await b.actions.unlock(id, 'pass phrase');
    expect(b.store.getState().data!.budget).toEqual([item]);
    expect(b.store.getState().data!.schema_version).toBe(4);
  });

  it('debounced autosave writes without an explicit flush', async () => {
    const { vault } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 5 });
    await a.actions.createProfile('Me', 'p');
    const id = a.store.getState().profileId!;
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await vi.waitFor(() => expect(a.store.getState().saveStatus).toBe('saved'));
    const r = await vault().unlock(id, 'p');
    expect(r.data.accounts).toEqual([card]);
  });

  it('lock flushes pending changes first', async () => {
    const { vault } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 60_000 });
    await a.actions.createProfile('Me', 'p');
    const id = a.store.getState().profileId!;
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await a.actions.lock();
    expect(a.store.getState().data).toBeNull();
    expect((await vault().unlock(id, 'p')).data.accounts).toEqual([card]);
  });

  it('wrong passphrase → error, store stays locked, blob unchanged', async () => {
    const { vault, store } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 1 });
    await a.actions.createProfile('Me', 'right');
    const id = a.store.getState().profileId!;
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await a.actions.lock();
    const before = JSON.stringify(await get(blobKey(id), store));
    const beforePrev = JSON.stringify(await vault().rawBlob(id, 'prev'));

    const b = createAppStore(vault());
    await b.actions.init();
    await expect(b.actions.unlock(id, 'wrong')).rejects.toBeInstanceOf(DecryptError);
    expect(b.store.getState().status).toBe('locked');
    expect(b.store.getState().data).toBeNull();
    expect(() => b.actions.update((d) => d)).toThrow();
    await b.actions.flush();
    expect(JSON.stringify(await get(blobKey(id), store))).toBe(before);
    expect(JSON.stringify(await vault().rawBlob(id, 'prev'))).toBe(beforePrev);
  });

  it('each save keeps the previous blob as :prev; a corrupted latest blob falls back to it', async () => {
    const { vault } = freshVault();
    const v = vault();
    const a = createAppStore(v, { debounceMs: 1 });
    await a.actions.createProfile('Me', 'p');
    const id = a.store.getState().profileId!;
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await a.actions.flush();
    const v1 = await v.rawBlob(id);
    a.actions.update((d) => ({ ...d, accounts: [{ ...card, balance_snapshot: 1 }] }));
    await a.actions.lock();
    expect(await v.rawBlob(id, 'prev')).toEqual(v1);

    // Corrupt the latest write.
    const cur = (await v.rawBlob(id))!;
    await v.writeRawBlob(id, { ...cur, ciphertext: cur.ciphertext.slice(0, -8) + 'AAAAAAA=' });
    const corrupted = await v.rawBlob(id);

    const b = createAppStore(vault());
    await b.actions.unlock(id, 'p');
    expect(b.store.getState().recoveredFromPrev).toBe(true);
    expect(b.store.getState().data!.accounts).toEqual([card]);
    expect(await v.rawBlob(id)).toEqual(corrupted); // unlocking never overwrites

    // Wrong passphrase still fails even with a prev blob present.
    await expect(vault().unlock(id, 'nope')).rejects.toBeInstanceOf(DecryptError);

    // Explicit rollback restores :prev as current.
    await b.actions.lock();
    await b.actions.rollback(id);
    const r = await vault().unlock(id, 'p');
    expect(r.recoveredFromPrev).toBe(false);
    expect(r.data.accounts).toEqual([card]);
  });

  it('profiles are independent; delete removes blob, prev and index entry', async () => {
    const { vault, store } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 1 });
    await a.actions.createProfile('Me', 'one');
    const me = a.store.getState().profileId!;
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await a.actions.createProfile('Business test', 'two'); // locks (and flushes) "Me" first
    const biz = a.store.getState().profileId!;
    expect(a.store.getState().data!.accounts).toEqual([]);
    const envMe = (await vault().rawBlob(me))!;
    const envBiz = (await vault().rawBlob(biz))!;
    expect(envMe.salt).not.toBe(envBiz.salt);
    await expect(vault().unlock(me, 'two')).rejects.toBeInstanceOf(DecryptError);
    expect((await vault().unlock(me, 'one')).data.accounts).toEqual([card]);

    await a.actions.deleteProfile(biz);
    expect(a.store.getState().status).toBe('locked');
    expect(a.store.getState().profiles.map((p) => p.id)).toEqual([me]);
    expect(await get(blobKey(biz), store)).toBeUndefined();
    expect(await vault().rawBlob(biz, 'prev')).toBeUndefined();
  });

  it('save failure keeps data in memory, reports error, and retries', async () => {
    const { vault } = freshVault();
    const v = vault();
    const a = createAppStore(v, { debounceMs: 1 });
    await a.actions.createProfile('Me', 'p');
    const id = a.store.getState().profileId!;
    const spy = vi.spyOn(v, 'save').mockRejectedValueOnce(new Error('QuotaExceeded'));
    a.actions.update((d) => ({ ...d, accounts: [card] }));
    await a.actions.flush();
    expect(a.store.getState().saveStatus).toBe('error');
    expect(a.store.getState().data!.accounts).toEqual([card]);
    await a.actions.flush();
    expect(a.store.getState().saveStatus).toBe('saved');
    spy.mockRestore();
    expect((await vault().unlock(id, 'p')).data.accounts).toEqual([card]);
  });

  it('migrate: v0 data gets empty collections; newer schema is refused', () => {
    const m = migrate({ meta: { created_at: 'x' } }, 0);
    expect(m).toMatchObject({ schema_version: 4, accounts: [], transactions: [], profile: null, consent: null, wealth: null, csv_mappings: [], budget: [] });
    expect(m.rules.length).toBeGreaterThan(0);
    expect(() => migrate({}, 99)).toThrow(/newer version/);
  });

  it('migrate v2 → v3: old $1,500 default starter buffer → $1,000; a chosen value is kept; sort key added', () => {
    const w = { id: 'w', updated_at: 'x', starter_buffer_target: 150_000, emergency_fund_months: 6, has_education_goal: false };
    const p = { id: 'p', updated_at: 'x', display_name: 'Me', income_type: 'w2', filing_status: 'single', state_code: 'VA', statement_period: 'monthly', tax_year: 2026, debt_strategy: 'avalanche' };
    const m = migrate({ meta: { created_at: 'x' }, wealth: w, profile: p, rules: [], csv_mappings: [] }, 2);
    expect(m.schema_version).toBe(4);
    expect(m.wealth).toMatchObject({ starter_buffer_target: 100_000, starter_buffer_user_set: false });
    expect(m.profile!.account_sort).toBe('due_soonest');
    expect(migrate({ meta: { created_at: 'x' }, wealth: { ...w, starter_buffer_target: 250_000 }, rules: [], csv_mappings: [] }, 2).wealth!.starter_buffer_target).toBe(250_000);
    // Already user-set at $1,500 (e.g. imported from a v3 file re-labelled v2): left alone.
    expect(migrate({ meta: { created_at: 'x' }, wealth: { ...w, starter_buffer_user_set: true }, rules: [], csv_mappings: [] }, 2).wealth!.starter_buffer_target).toBe(150_000);
  });
});

describe('lifecycle', () => {
  function fakeEnv() {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
    const win = new EventTarget();
    let t = 0;
    return { doc, win, now: () => t, advance: (ms: number) => { t += ms; } };
  }

  it('flushes on hidden and pagehide; auto-locks after 10 min hidden', async () => {
    const { vault } = freshVault();
    const a = createAppStore(vault(), { debounceMs: 60_000 });
    await a.actions.createProfile('Me', 'p');
    const id = a.store.getState().profileId!;
    const env = fakeEnv();
    const detach = attachLifecycle(a, env as never, 10 * 60_000);

    a.actions.update((d) => ({ ...d, accounts: [card] }));
    env.win.dispatchEvent(new Event('pagehide'));
    await a.actions.flush();
    expect((await vault().unlock(id, 'p')).data.accounts).toEqual([card]);

    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent(new Event('visibilitychange'));
    env.advance(5 * 60_000);
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent(new Event('visibilitychange'));
    expect(a.store.getState().status).toBe('unlocked');

    env.doc.visibilityState = 'hidden';
    env.doc.dispatchEvent(new Event('visibilitychange'));
    env.advance(10 * 60_000);
    env.doc.visibilityState = 'visible';
    env.doc.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(a.store.getState().status).toBe('locked'));
    detach();
  });
});
