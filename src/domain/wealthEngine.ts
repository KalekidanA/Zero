// Milestones — PLAN.md 4 (wealthEngine). Evaluated in order; the first match wins; stage_override wins if set.
// Pass accounts re-based to current balances (ledger.withCurrentBalances).
import { addMonths } from '../lib/date';
import { roundHalfEven } from '../lib/money';
import { isDebtKind } from './accounts';
import { cashFlowStatement } from './cashflow';
import { currentTarget, type CurrentTarget } from './debt/insights';
import { minimumPayment, monthlyInterest } from './debt/rates';
import { valueSign } from './ledger';
import { personalLiquidCash } from './networth';
import { periodContaining, type DateRange } from './periods';
import type { Account, Cents, ISODate, Profile, Transaction, WealthConfig, WealthStage } from './types';
import { DEFAULT_STARTER_BUFFER_TARGET, defaultEmergencyFundMonths } from './types';

export const STAGE_NAMES: Record<WealthStage, string> = {
  1: 'Starter safety buffer', 2: 'Debt elimination', 3: 'Full safety net', 4: 'Long-term investing',
  5: 'Education fund', 6: 'Mortgage freedom', 7: 'Wealth & generosity',
};

export const EARLY_STAGE_TIP = 'Fastest progress comes from two levers: trimming discretionary spending and adding short-term income.';
export const RETIREMENT_TARGET_RATE = 0.15;
export const RETIREMENT_CATEGORY = 'retirement_contribution';

/** The 3 complete calendar months before the month containing asOf. */
export function trailingWindow(asOf: ISODate, months = 3): DateRange {
  const thisMonth = periodContaining('monthly', asOf);
  return { start: addMonths(thisMonth.start, -months), end: periodContaining('monthly', addMonths(thisMonth.start, -1)).end };
}

/** True when transactions reach back to the start of the trailing window. */
export function hasTrailingData(txns: readonly Transaction[], asOf: ISODate, months = 3): boolean {
  const start = trailingWindow(asOf, months).start;
  return txns.some((t) => !t.deleted_at && t.date <= start);
}

const personalDebts = (accounts: readonly Account[]) => accounts.filter((a) => !a.deleted_at && !a.is_business && isDebtKind(a.kind) && a.balance_snapshot > 0);

/** Sum of this month's minimum payments on personal debts, split into interest and principal. */
export function personalMinimums(accounts: readonly Account[], asOf: ISODate): { total: Cents; principal: Cents } {
  let total = 0, principal = 0;
  for (const a of personalDebts(accounts)) {
    const i = monthlyInterest(a, a.balance_snapshot, asOf);
    const m = minimumPayment(a, a.balance_snapshot, i);
    total += m;
    principal += Math.max(0, m - i);
  }
  return { total, principal };
}

export interface EssentialMonthly { amount: Cents; source: 'actual' | 'estimate' }

/**
 * Trailing 3-month average of personal essential outflows (essential expenses, escrow, interest) plus the
 * principal part of current personal debt minimums. Fewer than 3 months of data → the profile estimate.
 */
export function essentialMonthly(accounts: readonly Account[], txns: readonly Transaction[], asOf: ISODate, estimate?: Cents): EssentialMonthly {
  if (!hasTrailingData(txns, asOf) && estimate !== undefined) return { amount: estimate, source: 'estimate' };
  const cf = cashFlowStatement(txns.filter((t) => !t.is_business), accounts, trailingWindow(asOf));
  return { amount: roundHalfEven(cf.essential / 3) + personalMinimums(accounts, asOf).principal, source: 'actual' };
}

/** Principal paid down on non-mortgage debts across all recorded transfers. */
function nonMortgagePrincipalPaid(accounts: readonly Account[], txns: readonly Transaction[]): Cents {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let paid = 0;
  for (const t of txns) {
    if (t.deleted_at || t.type !== 'transfer' || !t.transfer_account_id) continue;
    const src = byId.get(t.account_id), dst = byId.get(t.transfer_account_id);
    if (!src || !dst || !isDebtKind(dst.kind) || dst.kind === 'mortgage') continue;
    paid += -t.amount * valueSign(src.kind) - (t.interest_portion ?? 0);
  }
  return Math.max(0, paid);
}

/** Retirement contributions in `range`: transfers into retirement accounts, or anything categorized retirement_contribution. */
export function retirementContributions(accounts: readonly Account[], txns: readonly Transaction[], range: DateRange): Cents {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let sum = 0;
  for (const t of txns) {
    if (t.deleted_at || t.date < range.start || t.date > range.end) continue;
    const dst = t.transfer_account_id ? byId.get(t.transfer_account_id) : undefined;
    if (t.type === 'transfer' && dst?.kind === 'retirement') sum += Math.abs(t.amount);
    else if (t.category === RETIREMENT_CATEGORY) sum += Math.abs(t.amount);
  }
  return sum;
}

export interface Milestone {
  stage: WealthStage;
  name: string;
  /** 0–1, or null when the stage has no measurable target. */
  progress: number | null;
  current: Cents | null;
  target: Cents | null;
  overridden: boolean;
  /** Stage 2: the debt the chosen strategy is attacking. */
  debtTarget: CurrentTarget | null;
  essential: EssentialMonthly;
  tip: string | null;
}

export interface WealthInput {
  accounts: readonly Account[];
  txns: readonly Transaction[];
  profile: Profile;
  wealth: WealthConfig;
  asOf: ISODate;
}

const ratio = (cur: Cents, target: Cents) => (target <= 0 ? 1 : Math.max(0, Math.min(1, cur / target)));

export function evaluateMilestone(inp: WealthInput): Milestone {
  const { accounts, txns, profile, wealth, asOf } = inp;
  const live = accounts.filter((a) => !a.deleted_at);
  const cash = personalLiquidCash(live);
  const essential = essentialMonthly(live, txns, asOf, profile.essential_monthly_estimate);
  const debts = live.filter((a) => isDebtKind(a.kind) && a.balance_snapshot > 0);
  const nonMortgage = debts.filter((a) => a.kind !== 'mortgage').reduce((s, a) => s + a.balance_snapshot, 0);
  const mortgages = debts.filter((a) => a.kind === 'mortgage');
  const window = trailingWindow(asOf);

  const make = (stage: WealthStage, current: Cents | null, target: Cents | null, extra: Partial<Milestone> = {}): Milestone => ({
    stage, name: STAGE_NAMES[stage], current, target,
    progress: current !== null && target !== null ? ratio(current, target) : null,
    overridden: false, debtTarget: null, essential, tip: stage <= 2 ? EARLY_STAGE_TIP : null, ...extra,
  });

  const forStage = (s: WealthStage): Milestone => {
    switch (s) {
      case 1: return make(1, cash, wealth.starter_buffer_target);
      case 2: {
        const paid = nonMortgagePrincipalPaid(live, txns);
        return make(2, paid, paid + nonMortgage, {
          debtTarget: currentTarget([...live], profile.monthly_debt_budget, profile.debt_strategy, { asOf }),
        });
      }
      case 3: return make(3, cash, essential.amount * wealth.emergency_fund_months);
      case 4: {
        const gross = cashFlowStatement(txns, live, window).grossIncome;
        return make(4, retirementContributions(live, txns, window), roundHalfEven(gross * RETIREMENT_TARGET_RATE));
      }
      case 5: return make(5, null, null);
      case 6: {
        const orig = mortgages.reduce((s, a) => s + (a.original_principal ?? 0), 0);
        const bal = mortgages.reduce((s, a) => s + a.balance_snapshot, 0);
        return orig > 0 ? make(6, Math.max(0, orig - bal), orig) : make(6, null, null);
      }
      case 7: return make(7, null, null);
    }
  };

  if (wealth.stage_override) return { ...forStage(wealth.stage_override), overridden: true };
  if (cash < wealth.starter_buffer_target) return forStage(1);
  if (nonMortgage > 0) return forStage(2);
  const s3 = forStage(3);
  if (cash < s3.target!) return s3;
  const s4 = forStage(4);
  if (s4.current! < s4.target!) return s4;
  if (wealth.has_education_goal && !wealth.education_goal_met) return forStage(5);
  if (mortgages.length > 0) return forStage(6);
  return forStage(7);
}


/** The saved config, or defaults (starter $1,500; 3 months for W-2, 6 otherwise) when none was saved. */
export function wealthOrDefault(w: WealthConfig | null, income: Profile['income_type'], now: Date = new Date()): WealthConfig {
  return w ?? {
    id: 'default', updated_at: now.toISOString(), starter_buffer_target: DEFAULT_STARTER_BUFFER_TARGET,
    emergency_fund_months: defaultEmergencyFundMonths(income), has_education_goal: false,
  };
}
