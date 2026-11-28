// CSV auto-categorize rules — PLAN.md 7: "merchant contains X → category Y", user-editable,
// and a category the user changes on import is remembered as a new rule.
import { isDebtKind } from './accounts';
import type { AccountKind, CategoryRule, TransactionType } from './types';

/** Lowercase, punctuation → space, collapsed whitespace. Used for matching and for import_hash. */
export function normalizeMerchant(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Moves money between your own accounts: imported as 'adjustment' so it is never counted as income or spending twice. */
export const TRANSFER_CATEGORIES: readonly string[] = ['Card payment', 'Transfer'];
export const INTEREST_CATEGORY = 'Interest';

const DEFAULTS: readonly [string, string, boolean?][] = [
  ['payment thank you', 'Card payment'], ['autopay', 'Card payment'], ['online payment', 'Card payment'],
  ['card payment', 'Card payment'], ['pymt', 'Card payment'], ['transfer', 'Transfer'], ['interest charge', INTEREST_CATEGORY],
  ['purchase interest', INTEREST_CATEGORY], ['shell', 'Vehicle: fuel'], ['exxon', 'Vehicle: fuel'],
  ['chevron', 'Vehicle: fuel'], ['sunoco', 'Vehicle: fuel'], ['kroger', 'Groceries', true],
  ['safeway', 'Groceries', true], ['giant', 'Groceries', true], ['whole foods', 'Groceries', true],
  ['trader joe', 'Groceries', true], ['aldi', 'Groceries', true], ['walmart', 'Shopping'], ['target', 'Shopping'],
  ['amazon', 'Shopping'], ['netflix', 'Subscriptions'], ['spotify', 'Subscriptions'],
  ['dominion energy', 'Utilities', true], ['verizon', 'Phone', true],
];

export function defaultCategoryRules(now: Date = new Date(), newId: () => string = () => globalThis.crypto.randomUUID()): CategoryRule[] {
  const ts = now.toISOString();
  return DEFAULTS.map(([contains, category, ess]) => ({ id: newId(), updated_at: ts, contains, category, ...(ess ? { is_essential: true } : {}) }));
}

/**
 * First matching live rule wins; longer patterns are tried first so "uber eats" beats "uber".
 * Returns null when nothing matches.
 */
export function categorize(merchant: string, rules: readonly CategoryRule[]): CategoryRule | null {
  const m = normalizeMerchant(merchant);
  if (!m) return null;
  const sorted = rules.filter((r) => !r.deleted_at && normalizeMerchant(r.contains)).sort((a, b) => normalizeMerchant(b.contains).length - normalizeMerchant(a.contains).length);
  return sorted.find((r) => ` ${m} `.includes(` ${normalizeMerchant(r.contains)}`)) ?? null;
}

/**
 * Transaction type for an imported row. `value` is the change from the user's side: − = money out
 * (purchase, withdrawal), + = money in (deposit, refund, payment received by a card).
 */
export function importedType(value: number, category: string, kind: AccountKind): TransactionType {
  if (TRANSFER_CATEGORIES.includes(category)) return 'adjustment';
  if (category === INTEREST_CATEGORY && value < 0) return 'interest_charge';
  if (value > 0 && !isDebtKind(kind)) return 'income';
  return 'expense'; // a + on a debt is a refund: a negative expense
}

/**
 * Remember a category the user chose: update the rule for this exact merchant, or add one.
 * Returns the same list when nothing would change.
 */
export function learnRule(rules: CategoryRule[], merchant: string, category: string, now: Date = new Date(), newId: () => string = () => globalThis.crypto.randomUUID()): CategoryRule[] {
  const key = normalizeMerchant(merchant);
  const cat = category.trim();
  if (!key || !cat) return rules;
  if (categorize(merchant, rules)?.category === cat) return rules;
  const ts = now.toISOString();
  const i = rules.findIndex((r) => !r.deleted_at && normalizeMerchant(r.contains) === key);
  if (i >= 0) return rules.map((r, j) => (j === i ? { ...r, category: cat, updated_at: ts } : r));
  return [...rules, { id: newId(), updated_at: ts, contains: key, category: cat }];
}
