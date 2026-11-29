import { money } from './format';
import { tone, toneOf, type MoneyKind } from './tokens';

/** Formatted cents, colored by kind (auto = green if ≥ 0, red if < 0). Formatting only; no math. */
export function Money({ value, kind = 'auto', className = '' }: { value: number; kind?: MoneyKind; className?: string }) {
  return <span className={`tabular-nums ${tone[toneOf(kind, value)].text} ${className}`}>{money(value)}</span>;
}
