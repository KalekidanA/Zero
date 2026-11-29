// The decrypted contents of one profile's blob.
import type { Account, CategoryRule, CsvMapping, LegalConsent, Profile, RecurringItem, Transaction, WealthConfig } from '../domain/types';
import { defaultCategoryRules } from '../domain/categorize';
import { DEFAULT_SORT_KEY, DEFAULT_STARTER_BUFFER_TARGET } from '../domain/types';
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
  /** CSV auto-categorize rules (v2). */
  rules: CategoryRule[];
  /** Saved CSV column mappings (v2). */
  csv_mappings: CsvMapping[];
  /** Budget: recurring income and bills (v4). */
  budget: RecurringItem[];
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
    rules: defaultCategoryRules(now),
    csv_mappings: [],
    budget: [],
    meta: { created_at: now.toISOString() },
  };
}

/** Upgrade older data to SCHEMA_VERSION. Runs on load and on .zero import. */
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
  // v1 → v2: category rules (seeded with the defaults) and saved CSV mappings.
  if (fromVersion < 2) {
    d.rules ??= defaultCategoryRules();
    d.csv_mappings ??= [];
  }
  // v2 → v3: starter buffer default $1,500 → $1,000 (only if the user never chose it); account sort key.
  if (fromVersion < 3) {
    if (d.wealth && d.wealth.starter_buffer_user_set === undefined) {
      d.wealth = { ...d.wealth, starter_buffer_target: d.wealth.starter_buffer_target === 150_000 ? DEFAULT_STARTER_BUFFER_TARGET : d.wealth.starter_buffer_target, starter_buffer_user_set: false };
    }
    if (d.profile && !d.profile.account_sort) d.profile = { ...d.profile, account_sort: DEFAULT_SORT_KEY };
  }
  // v3 → v4: budget (recurring income and bills).
  if (fromVersion < 4) d.budget ??= [];
  d.schema_version = SCHEMA_VERSION;
  return d as VaultData;
}
