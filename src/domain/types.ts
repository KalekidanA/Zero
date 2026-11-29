// Data model — PLAN.md section 2.
import type { Cents } from '../lib/money';
import type { ISODate } from '../lib/date';

export type { Cents, ISODate };
/** Decimal rate: 0.2499 = 24.99% APR. */
export type Rate = number;
/** Full ISO-8601 datetime, e.g. '2026-11-28T17:48:00.000Z'. */
export type ISODateTime = string;
/** 1–28 (avoids month-length edge cases for statement/due days). */
export type DayOfMonth = number;

/** Every record has these. Soft delete via deleted_at (a tombstone, respected by Smart Merge). */
export interface BaseRecord {
  id: string; // uuid
  updated_at: ISODateTime;
  deleted_at?: ISODateTime;
}

export type IncomeType = 'w2' | '1099' | 'business' | 'hybrid';
export type FilingStatus = 'single' | 'married_joint' | 'married_separate' | 'head_household';
export type StatementPeriod = 'biweekly' | 'monthly' | 'annual';
export type DebtStrategy = 'avalanche' | 'snowball' | 'custom';

export interface Profile extends BaseRecord {
  display_name: string;
  income_type: IncomeType;
  filing_status: FilingStatus;
  state_code: 'VA' | string;
  state_flat_rate_override?: Rate;
  statement_period: StatementPeriod;
  biweekly_anchor_date?: ISODate;
  tax_year: number;
  /** Used until 3 months of data exist. */
  essential_monthly_estimate?: Cents;
  debt_strategy: DebtStrategy;
  /** Debt page budget: 'budget' = Available for debt repayment (default when budget items exist); 'custom' = monthly_debt_budget. */
  debt_budget_source?: 'budget' | 'custom';
  /** Set when the user saves a plan on the Debt tab ("Use … as my plan"). */
  debt_strategy_saved_at?: ISODateTime;
  monthly_debt_budget?: Cents;
  /** Money tab account order (default 'due_soonest'). */
  account_sort?: SortKey;
}

export type SortKey = 'due_soonest' | 'balance_desc' | 'balance_asc' | 'apr_desc' | 'interest_desc' | 'name_asc';
export const DEFAULT_SORT_KEY: SortKey = 'due_soonest';

export interface LegalConsent extends BaseRecord {
  terms_version: string;
  accepted_at: ISODateTime;
}

export type AccountKind =
  | 'checking' | 'savings' | 'cash' | 'credit_card'
  | 'auto_loan' | 'student_loan' | 'personal_loan' | 'mortgage' | 'heloc'
  | 'investment' | 'retirement';

export type MinPaymentRule =
  /** Most common: 1% + interest, $25–40 floor. */
  | { type: 'percent_plus_interest'; percent: Rate; floor: Cents }
  /** e.g. 2–3% of balance. */
  | { type: 'percent'; percent: Rate; floor: Cents }
  | { type: 'fixed'; amount: Cents };

export interface Account extends BaseRecord {
  name: string;
  institution: string;
  is_business: boolean;
  kind: AccountKind;
  /** Debts are stored as POSITIVE owed amounts. */
  balance_snapshot: Cents;
  snapshot_date: ISODate;
  // credit cards
  apr?: Rate;
  credit_limit?: Cents;
  statement_day?: DayOfMonth;
  due_day?: DayOfMonth;
  promo_apr?: Rate;
  promo_end_date?: ISODate;
  min_rule?: MinPaymentRule;
  /** What the user actually intends to pay monthly. */
  planned_payment?: Cents;
  // installment loans
  original_principal?: Cents;
  term_months?: number;
  first_payment_date?: ISODate;
  /** P&I; computed if blank. */
  scheduled_payment?: Cents;
  /** Mortgage taxes/insurance — NOT principal or interest. */
  escrow_monthly?: Cents;
  extra_principal_monthly?: Cents;
  /** For the 'custom' strategy. */
  custom_priority?: number;
}

export type TransactionType = 'income' | 'expense' | 'transfer' | 'interest_charge' | 'tax_payment' | 'adjustment';
export type TransactionSource = 'manual' | 'csv_import' | 'ocr_receipt';

export interface Transaction extends BaseRecord {
  account_id: string;
  date: ISODate;
  /** Sign is relative to the ACCOUNT: + increases the account balance. */
  amount: Cents;
  type: TransactionType;
  /** Required for type 'transfer' (creates the mirror effect). */
  transfer_account_id?: string;
  /** For loan payments: auto-filled from schedule, editable. */
  interest_portion?: Cents;
  merchant: string;
  category: string;
  is_business: boolean;
  is_essential: boolean;
  source: TransactionSource;
  import_hash?: string;
  notes?: string;
  /** For 'tax_payment': the tax year the payment counts toward (a Jan 15 payment is usually for last year). */
  tax_year?: number;
  /** For 'tax_payment': who it was paid to. */
  tax_jurisdiction?: 'federal' | 'state';
}

export type WealthStage = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface WealthConfig extends BaseRecord {
  /** Default 100000 ($1,000). */
  starter_buffer_target: Cents;
  /** True once the user has chosen the target themselves (Today pencil or Settings). */
  starter_buffer_user_set?: boolean;
  /** 3 for W-2, 6 otherwise. */
  emergency_fund_months: number;
  has_education_goal: boolean;
  /** Set when the education goal is fully funded (moves the milestone past stage 5). */
  education_goal_met?: boolean;
  stage_override?: WealthStage;
}

export const DEBT_KINDS: readonly AccountKind[] = [
  'credit_card', 'auto_loan', 'student_loan', 'personal_loan', 'mortgage', 'heloc',
];

export const DEFAULT_STARTER_BUFFER_TARGET: Cents = 100_000;

export function defaultEmergencyFundMonths(income: IncomeType): number {
  return income === 'w2' ? 3 : 6;
}

export type BudgetFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'quarterly' | 'annual';

/** Planned income or bill (UPDATE_01 F1). Debt payments are NOT budget items; they come from debt accounts. */
export interface RecurringItem extends BaseRecord {
  name: string;
  kind: 'income' | 'expense';
  /** Positive cents per occurrence. */
  amount: Cents;
  frequency: BudgetFrequency;
  /** A real pay/bill date (for a future bill calendar). */
  anchor_date: ISODate;
  category: string;
  is_essential: boolean;
  is_business: boolean;
  active: boolean;
}

/** CSV auto-categorize rule (PLAN.md 7): merchant contains `contains` → `category`. */
export interface CategoryRule extends BaseRecord {
  /** Matched case-insensitively against the normalized merchant. */
  contains: string;
  category: string;
  is_essential?: boolean;
}

/** Saved CSV column mapping per institution (PLAN.md 7). Column values are header names. */
export interface CsvMapping extends BaseRecord {
  institution: string;
  /** Normalized header row this mapping was made for. */
  header_signature: string;
  date_col: string;
  description_col: string;
  amount_col?: string;
  debit_col?: string;
  credit_col?: string;
  /** Single amount column only: true when purchases/withdrawals are positive in the file. */
  charges_positive: boolean;
}
