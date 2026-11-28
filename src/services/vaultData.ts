// The decrypted contents of one profile's blob.
import type { Account, LegalConsent, Profile, Transaction, WealthConfig } from '../domain/types';
import { SCHEMA_VERSION } from './crypto';

export interface VaultData {
  schema_version: number;
  /** null until quick setup is done. */
  profile: Profile | null;
  /** null until the legal disclaimer is accepted. */
  consent: LegalConsent | null;
  accounts: Account[];
  transactions: Transaction[];
  wealth: WealthConfig | null;
  meta: { created_at: string; last_export_at?: string };
}

export function emptyVaultData(now = new Date()): VaultData {
  return {
    schema_version: SCHEMA_VERSION,
    profile: null,
    consent: null,
    accounts: [],
    transactions: [],
    wealth: null,
    meta: { created_at: now.toISOString() },
  };
}

/** Upgrade older data to SCHEMA_VERSION. Runs on load (and on import in Phase 5). */
export function migrate(data: unknown, fromVersion: number): VaultData {
  if (fromVersion > SCHEMA_VERSION) throw new Error(`Data is from a newer version of Zero (schema ${fromVersion}). Update the app.`);
  const d = { ...(data as Partial<VaultData>) };
  // v0 → v1: fill any missing collections.
  if (fromVersion < 1) {
    d.accounts ??= [];
    d.transactions ??= [];
    d.profile ??= null;
    d.consent ??= null;
    d.wealth ??= null;
    d.meta ??= { created_at: new Date().toISOString() };
  }
  d.schema_version = SCHEMA_VERSION;
  return d as VaultData;
}
