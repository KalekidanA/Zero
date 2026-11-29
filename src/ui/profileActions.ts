// Small shared writers for profile / wealth settings (no math).
import { actions } from '../app';
import { wealthOrDefault } from '../domain/wealthEngine';
import type { Cents, Profile, WealthConfig } from '../domain/types';

export const setProfile = (p: Partial<Profile>) =>
  actions.update((d) => (d.profile ? { ...d, profile: { ...d.profile, ...p, updated_at: new Date().toISOString() } } : d));

export const setWealth = (patch: Partial<WealthConfig>, income: Profile['income_type']) =>
  actions.update((d) => ({ ...d, wealth: { ...wealthOrDefault(d.wealth, income), ...patch, id: d.wealth?.id ?? globalThis.crypto.randomUUID(), updated_at: new Date().toISOString() } }));

/** The user chose the starter emergency fund target (Today pencil or Settings). */
export const setStarterTarget = (target: Cents, income: Profile['income_type']) =>
  setWealth({ starter_buffer_target: target, starter_buffer_user_set: true }, income);
