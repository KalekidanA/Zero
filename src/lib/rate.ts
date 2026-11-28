import type { Rate } from '../domain/types';

/** "24.99" or "24.99%" → 0.2499. Up to 4 decimals of percent. null if invalid or negative. */
export function parsePercent(input: string): Rate | null {
  const s = input.trim().replace(/%$/, '').trim();
  if (!/^\d*(\.\d{0,4})?$/.test(s) || s === '' || s === '.') return null;
  return Math.round(Number(s) * 10_000) / 1_000_000;
}

/** 0.2499 → "24.99%". */
export function formatRate(r: Rate, maxDecimals = 2): string {
  return `${(Math.round(r * 1_000_000) / 10_000).toFixed(maxDecimals).replace(/\.?0+$/, '')}%`;
}

/** 0.2499 → "24.99" (for input fields). */
export function rateToInput(r: Rate | undefined): string {
  return r === undefined ? '' : String(Math.round(r * 1_000_000) / 10_000);
}
