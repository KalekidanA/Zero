// App state (Zustand) + autosave. PLAN.md 6.1: every change hits IndexedDB within ≤300 ms,
// the store is only ever hydrated from a successful decrypt, and failures never overwrite saved data.
import { createStore, type StoreApi } from 'zustand/vanilla';
import { newKeyMaterial } from './crypto';
import { exportEnvelopeText, exportFilename } from './profileTransfer';
import { requestPersistentStorage, Vault, type ProfileIndexEntry, type Session } from './vault';
import { emptyVaultData, type VaultData } from './vaultData';
import { today } from '../lib/date';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type StoragePersistence = 'persistent' | 'not_persistent' | 'unsupported';

export interface AppState {
  status: 'loading' | 'locked' | 'unlocked';
  profiles: ProfileIndexEntry[];
  /** Profile id currently selected on the picker / unlocked. */
  profileId: string | null;
  data: VaultData | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  recoveredFromPrev: boolean;
  storagePersistence: StoragePersistence | null;
  /** Storage could not be opened at all (status stays 'loading'; nothing is written). */
  initError: string | null;
}

export interface AppActions {
  init(): Promise<void>;
  createProfile(name: string, passphrase: string): Promise<void>;
  unlock(profileId: string, passphrase: string): Promise<void>;
  /** Flush pending saves, then forget the key and data. */
  lock(): Promise<void>;
  /** Apply a change; autosaved after `debounceMs`. */
  update(fn: (d: VaultData) => VaultData): void;
  /** Write any pending change now. */
  flush(): Promise<void>;
  deleteProfile(profileId: string): Promise<void>;
  renameProfile(profileId: string, name: string): Promise<void>;
  rollback(profileId: string): Promise<void>;
  /**
   * Encrypt the open profile as a .zero file (PLAN 6). Without a transfer password it opens with the profile
   * passphrase. Records meta.last_export_at.
   */
  exportBackup(transferPassword?: string, now?: Date): Promise<{ filename: string; text: string }>;
  /** Choose a profile on the picker (null = back to the list). Locks the open one first. */
  selectProfile(profileId: string | null): Promise<void>;
}

export interface AppStore {
  store: StoreApi<AppState>;
  actions: AppActions;
}

const initial: AppState = {
  status: 'loading',
  profiles: [],
  profileId: null,
  data: null,
  saveStatus: 'idle',
  saveError: null,
  recoveredFromPrev: false,
  storagePersistence: null,
  initError: null,
};

export function createAppStore(vault: Vault = new Vault(), opts: { debounceMs?: number } = {}): AppStore {
  const debounceMs = opts.debounceMs ?? 300;
  const store = createStore<AppState>(() => ({ ...initial }));
  let session: Session | null = null; // the key never enters React state
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let chain: Promise<void> = Promise.resolve();

  const writeNow = (): Promise<void> => {
    if (timer) { clearTimeout(timer); timer = null; }
    chain = chain.then(async () => {
      const { data } = store.getState();
      if (!dirty || !session || !data) return;
      dirty = false;
      store.setState({ saveStatus: 'saving' });
      try {
        await vault.save(session, data);
        if (!dirty) store.setState({ saveStatus: 'saved', saveError: null });
      } catch (e) {
        dirty = true; // retry on the next change or flush
        store.setState({ saveStatus: 'error', saveError: e instanceof Error ? e.message : String(e) });
      }
    });
    return chain;
  };

  const clearSession = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    session = null;
    dirty = false;
    store.setState({ status: 'locked', data: null, saveStatus: 'idle', saveError: null, recoveredFromPrev: false });
  };

  const afterUnlock = async (s: Session, data: VaultData, recoveredFromPrev: boolean) => {
    session = s;
    dirty = false;
    store.setState({ status: 'unlocked', profileId: s.profileId, data, recoveredFromPrev, saveStatus: 'saved', saveError: null });
    if (store.getState().storagePersistence === null) {
      store.setState({ storagePersistence: await requestPersistentStorage() });
    }
  };

  const actions: AppActions = {
    async init() {
      let profiles;
      try {
        profiles = await vault.listProfiles();
      } catch (e) {
        store.setState({ initError: e instanceof Error ? e.message : String(e) });
        return;
      }
      store.setState({ status: 'locked', profiles, profileId: profiles.length === 1 ? profiles[0]!.id : null });
    },
    async createProfile(name, passphrase) {
      await actions.lock();
      const r = await vault.createProfile(name, passphrase, emptyVaultData());
      store.setState({ profiles: await vault.listProfiles() });
      await afterUnlock(r.session, r.data, false);
    },
    async unlock(profileId, passphrase) {
      await actions.lock();
      const r = await vault.unlock(profileId, passphrase); // throws on wrong passphrase; store stays locked
      await afterUnlock(r.session, r.data, r.recoveredFromPrev);
    },
    async lock() {
      if (!session) return;
      await writeNow();
      clearSession();
    },
    update(fn) {
      const { data } = store.getState();
      if (!session || !data) throw new Error('Locked');
      store.setState({ data: fn(data), saveStatus: 'saving' });
      dirty = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void writeNow(), debounceMs);
    },
    flush: () => writeNow(),
    async exportBackup(transferPassword, now = new Date()) {
      const { data } = store.getState();
      if (!session || !data) throw new Error('Locked');
      const km = transferPassword ? await newKeyMaterial(transferPassword, session.iterations) : session;
      const text = await exportEnvelopeText(km, data);
      actions.update((d) => ({ ...d, meta: { ...d.meta, last_export_at: now.toISOString() } }));
      return { filename: exportFilename(today(now)), text };
    },
    async deleteProfile(profileId) {
      if (session?.profileId === profileId) clearSession();
      await chain;
      await vault.deleteProfile(profileId);
      const profiles = await vault.listProfiles();
      store.setState({ profiles, profileId: store.getState().profileId === profileId ? null : store.getState().profileId });
    },
    async renameProfile(profileId, name) {
      await vault.renameProfile(profileId, name);
      store.setState({ profiles: await vault.listProfiles() });
    },
    async rollback(profileId) {
      if (session?.profileId === profileId) throw new Error('Lock the profile first');
      await vault.rollback(profileId);
    },
    async selectProfile(profileId) {
      await actions.lock();
      store.setState({ profileId });
    },
  };

  return { store, actions };
}

/**
 * Flush on visibilitychange→hidden and pagehide; auto-lock after `autoLockMs` in the background.
 * Returns a detach function.
 */
export function attachLifecycle(
  app: AppStore,
  env: { doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>; win: Pick<Window, 'addEventListener' | 'removeEventListener'>; now?: () => number },
  autoLockMs = 10 * 60_000,
): () => void {
  const now = env.now ?? Date.now;
  let hiddenAt: number | null = null;
  let lockTimer: ReturnType<typeof setTimeout> | null = null;
  const onVis = () => {
    if (env.doc.visibilityState === 'hidden') {
      void app.actions.flush();
      hiddenAt = now();
      lockTimer = setTimeout(() => void app.actions.lock(), autoLockMs);
    } else {
      if (lockTimer) { clearTimeout(lockTimer); lockTimer = null; }
      // Timers can be frozen in the background, so check elapsed time on return too.
      if (hiddenAt !== null && now() - hiddenAt >= autoLockMs) void app.actions.lock();
      hiddenAt = null;
    }
  };
  const onPageHide = () => void app.actions.flush();
  env.doc.addEventListener('visibilitychange', onVis);
  env.win.addEventListener('pagehide', onPageHide);
  return () => {
    env.doc.removeEventListener('visibilitychange', onVis);
    env.win.removeEventListener('pagehide', onPageHide);
    if (lockTimer) clearTimeout(lockTimer);
  };
}
