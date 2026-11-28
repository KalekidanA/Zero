// Test fixtures only (not used by app code).
import type { Account } from '../types';

let seq = 0;

export function debt(p: Partial<Account> & Pick<Account, 'kind' | 'balance_snapshot'>): Account {
  seq += 1;
  return {
    id: p.id ?? `d${seq}`,
    updated_at: '2026-01-01T00:00:00.000Z',
    name: p.name ?? `Debt ${seq}`,
    institution: 'Test',
    is_business: false,
    snapshot_date: '2026-01-01',
    ...p,
  };
}

/** Deterministic PRNG (mulberry32) so property tests are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
