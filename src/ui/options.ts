import type { DebtStrategy, FilingStatus, IncomeType, StatementPeriod } from '../domain/types';

export const INCOME_TYPES = [['w2', 'W-2 employee'], ['1099', '1099 / gig'], ['business', 'Business owner'], ['hybrid', 'W-2 + 1099']] as const satisfies readonly (readonly [IncomeType, string])[];
export const FILING_STATUSES = [['single', 'Single'], ['married_joint', 'Married filing jointly'], ['married_separate', 'Married filing separately'], ['head_household', 'Head of household']] as const satisfies readonly (readonly [FilingStatus, string])[];
export const STATEMENT_PERIODS = [['biweekly', 'Bi-weekly'], ['monthly', 'Monthly'], ['annual', 'Annual']] as const satisfies readonly (readonly [StatementPeriod, string])[];
export const STRATEGIES = [['avalanche', 'Avalanche (highest APR first)'], ['snowball', 'Snowball (smallest balance first)'], ['custom', 'Custom order']] as const satisfies readonly (readonly [DebtStrategy, string])[];
