export type Cents = number; // always an integer

const EPS = 1e-9;

/**
 * Round a (possibly fractional) cent amount to an integer, ties to even (banker's rounding).
 * A tiny tolerance absorbs float noise, so 2.5000000000001 and 2.4999999999999 both count as a tie.
 */
export function roundHalfEven(x: number): Cents {
  if (!Number.isFinite(x)) throw new RangeError(`roundHalfEven: not finite: ${x}`);
  const floor = Math.floor(x);
  const diff = x - floor;
  const tol = EPS * Math.max(1, Math.abs(x));
  let r: number;
  if (Math.abs(diff - 0.5) <= tol) r = floor % 2 === 0 ? floor : floor + 1;
  else r = diff < 0.5 ? floor : floor + 1;
  return r === 0 ? 0 : r; // normalize -0
}

export function isCents(x: unknown): x is Cents {
  return typeof x === 'number' && Number.isSafeInteger(x);
}

/** Dollars (number) → cents, half-even. Prefer parseDollars for user input strings. */
export function dollarsToCents(dollars: number): Cents {
  return roundHalfEven(dollars * 100);
}

/** Parse user input like "1,234.56", "$12", "-0.5", "(40.00)". Returns null if invalid. Exact (no float math). */
export function parseDollars(input: string): Cents | null {
  let s = input.trim().replace(/[$,\s]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === '' && (m[2] ?? '') === '')) return null;
  const whole = m[1] === '' ? 0 : Number(m[1]);
  const frac = m[2] ?? '';
  // Exact half-even on the fractional digits beyond cents.
  const centsDigits = (frac + '00').slice(0, 2);
  let cents = whole * 100 + Number(centsDigits);
  const rest = frac.slice(2);
  if (rest !== '' && /[1-9]/.test(rest)) {
    const first = Number(rest[0]);
    const tail = rest.slice(1);
    const roundUp = first > 5 || (first === 5 && (/[1-9]/.test(tail) || cents % 2 === 1));
    if (roundUp) cents += 1;
  }
  if (!Number.isSafeInteger(cents)) return null;
  return neg && cents !== 0 ? -cents : cents;
}

const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** 123456 → "$1,234.56"; -500 → "-$5.00". */
export function formatCents(c: Cents): string {
  if (!isCents(c)) throw new RangeError(`formatCents: not integer cents: ${c}`);
  return fmt.format(c / 100);
}
