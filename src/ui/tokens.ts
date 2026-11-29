// Money colors — UPDATE_01 A1. Green = cash / income / assets / positive; red = debt / expenses / liabilities / negative.
export type MoneyKind = 'cash' | 'debt' | 'auto';

export const tone = {
  cash: { text: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  debt: { text: 'text-rose-600', bg: 'bg-rose-50', border: 'border-rose-200' },
} as const;

/** Resolve 'auto' by sign: ≥ 0 → cash, < 0 → debt. */
export function toneOf(kind: MoneyKind, value: number): keyof typeof tone {
  if (kind === 'auto') return value < 0 ? 'debt' : 'cash';
  return kind;
}
