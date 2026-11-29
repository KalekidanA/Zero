// PLAN.md 6 / 6.1 / 6.2: one encrypted blob per profile in IndexedDB, plus a one-step rollback copy.
// Never localStorage / sessionStorage. Never overwrite a blob we could not decrypt.
import { createStore, delMany, get, getMany, set, setMany, type UseStore } from 'idb-keyval';
import { DecryptError, decryptJSON, encryptJSON, keyForEnvelope, newKeyMaterial, PBKDF2_ITERATIONS, type Envelope, type KeyMaterial } from './crypto';
import { emptyVaultData, migrate, type VaultData } from './vaultData';

export interface ProfileIndexEntry {
  id: string;
  display_name: string;
  created_at: string;
}

const INDEX_KEY = 'zero:profiles';
export const blobKey = (id: string) => `zero:${id}`;
export const prevKey = (id: string) => `zero:${id}:prev`;

let defaultStore: UseStore | undefined;
/** Lazily created so tests can install fake-indexeddb first. */
export function zeroStore(): UseStore {
  defaultStore ??= createStore('zero', 'kv');
  return defaultStore;
}

export interface Session extends KeyMaterial {
  profileId: string;
}

export interface UnlockResult {
  session: Session;
  data: VaultData;
  /** True when the latest blob was unreadable and the previous save was used instead. */
  recoveredFromPrev: boolean;
}

export class Vault {
  constructor(private store: UseStore = zeroStore(), private iterations = PBKDF2_ITERATIONS) {}

  async listProfiles(): Promise<ProfileIndexEntry[]> {
    return (await get<ProfileIndexEntry[]>(INDEX_KEY, this.store)) ?? [];
  }

  async createProfile(displayName: string, passphrase: string, data: VaultData = emptyVaultData()): Promise<UnlockResult> {
    const name = displayName.trim();
    if (!name) throw new Error('Profile name is required');
    if (!passphrase) throw new Error('Passphrase is required');
    const id = globalThis.crypto.randomUUID();
    const km = await newKeyMaterial(passphrase, this.iterations);
    const env = await encryptJSON(km, data);
    const index = await this.listProfiles();
    const entry: ProfileIndexEntry = { id, display_name: name, created_at: new Date().toISOString() };
    await setMany([[blobKey(id), env], [INDEX_KEY, [...index, entry]]], this.store);
    return { session: { ...km, profileId: id }, data, recoveredFromPrev: false };
  }

  /** Throws DecryptError on wrong passphrase. Never writes. */
  async unlock(profileId: string, passphrase: string): Promise<UnlockResult> {
    const [cur, prev] = await getMany<Envelope | undefined>([blobKey(profileId), prevKey(profileId)], this.store);
    if (!cur && !prev) throw new Error('No saved data for this profile');
    if (cur) {
      try {
        const km = await keyForEnvelope(passphrase, cur);
        const raw = await decryptJSON(km.key, cur);
        return { session: { ...km, profileId }, data: migrate(raw, cur.schema_version), recoveredFromPrev: false };
      } catch (e) {
        if (!(e instanceof DecryptError) || !prev) throw e instanceof DecryptError ? e : new DecryptError();
      }
    }
    // The latest blob failed. If the previous one opens with this passphrase, the latest was corrupted.
    const km = await keyForEnvelope(passphrase, prev!);
    const raw = await decryptJSON(km.key, prev!);
    return { session: { ...km, profileId }, data: migrate(raw, prev!.schema_version), recoveredFromPrev: !!cur };
  }

  /** Encrypt and write; the current blob moves to :prev in the same transaction. */
  async save(session: Session, data: VaultData): Promise<void> {
    const env = await encryptJSON(session, data);
    const old = await get<Envelope>(blobKey(session.profileId), this.store);
    const entries: [IDBValidKey, unknown][] = [[blobKey(session.profileId), env]];
    if (old) entries.unshift([prevKey(session.profileId), old]);
    await setMany(entries, this.store);
  }

  /** Put the previous save back as the current blob (the bad one is kept as :prev). */
  async rollback(profileId: string): Promise<void> {
    const [cur, prev] = await getMany<Envelope | undefined>([blobKey(profileId), prevKey(profileId)], this.store);
    if (!prev) throw new Error('No previous save to roll back to');
    await setMany(cur ? [[blobKey(profileId), prev], [prevKey(profileId), cur]] : [[blobKey(profileId), prev]], this.store);
  }

  async renameProfile(profileId: string, displayName: string): Promise<void> {
    const index = await this.listProfiles();
    await set(INDEX_KEY, index.map((p) => (p.id === profileId ? { ...p, display_name: displayName.trim() } : p)), this.store);
  }

  async deleteProfile(profileId: string): Promise<void> {
    const index = await this.listProfiles();
    await set(INDEX_KEY, index.filter((p) => p.id !== profileId), this.store);
    await delMany([blobKey(profileId), prevKey(profileId)], this.store);
  }

  /** Raw envelope (tests / diagnostics). */
  async rawBlob(profileId: string, which: 'current' | 'prev' = 'current'): Promise<Envelope | undefined> {
    return get<Envelope>(which === 'current' ? blobKey(profileId) : prevKey(profileId), this.store);
  }

  async writeRawBlob(profileId: string, env: unknown): Promise<void> {
    await set(blobKey(profileId), env, this.store);
  }
}

/** PLAN 6.1: ask the browser not to evict our storage. */
export async function requestPersistentStorage(): Promise<'persistent' | 'not_persistent' | 'unsupported'> {
  const s = globalThis.navigator?.storage;
  if (!s?.persist) return 'unsupported';
  try {
    if (await s.persisted?.()) return 'persistent';
    return (await s.persist()) ? 'persistent' : 'not_persistent';
  } catch {
    return 'not_persistent';
  }
}
