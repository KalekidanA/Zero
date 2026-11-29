// Cash flow statement — PLAN.md 4. Transfers are excluded (moving your own money isn't income or spending);
// the interest part of a loan payment and card interest charges are expenses.
import { valueSign } from './ledger';
import { inRange, type DateRange } from './periods';
import { isDebtKind } from './accounts';
import type { Account, Cents, Transaction } from './types';

export interface CashFlowStatement {
  range: DateRange;
  /** Non-business income (W-2 wages, interest, other). */
  personalIncome: Cents;
  /** 1099 / business income. */
  businessIncome: Cents;
  grossIncome: Cents;
  /** Estimated tax set-aside on business income (from the tax engine; 0 until it is wired in). */
  taxSetAside: Cents;
  /** Essential expenses + escrow + personal interest (card interest charges and loan interest portions). */
  essential: Cents;
  /** Of `essential`, how much was interest. */
  essentialInterest: Cents;
  discretionary: Cents;
  /** Business operating expenses, including business interest. */
  business: Cents;
  /** Of `business`, how much was interest. */
  businessInterest: Cents;
  netCashFlow: Cents;
  /** Info only: money moved to debts that reduced what you owe. */
  debtPrincipalPaid: Cents;
  /** Info only: estimated tax payments made (funded by the set-aside, so not subtracted again). */
  taxPaid: Cents;
}

export interface CashFlowOptions { taxSetAside?: Cents }

export function cashFlowStatement(txns: readonly Transaction[], accounts: readonly Account[], range: DateRange, opts: CashFlowOptions = {}): CashFlowStatement {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let businessInterest = 0;
  let personalIncome = 0, businessIncome = 0, essential = 0, essentialInterest = 0, discretionary = 0, business = 0, debtPrincipalPaid = 0, taxPaid = 0;
  const addExpense = (t: Transaction, amt: Cents, interest: boolean) => {
    if (t.is_business) { business += amt; if (interest) businessInterest += amt; }
    else if (interest) { essential += amt; essentialInterest += amt; }
    else if (t.is_essential) essential += amt;
    else discretionary += amt;
  };
  for (const t of txns) {
    if (t.deleted_at || !inRange(t.date, range)) continue;
    const a = byId.get(t.account_id);
    if (!a) continue;
    const value = t.amount * valueSign(a.kind); // net-worth change on this account
    switch (t.type) {
      case 'income': if (t.is_business) businessIncome += value; else personalIncome += value; break;
      case 'expense': addExpense(t, -value, false); break;
      case 'interest_charge': addExpense(t, -value, true); break;
      case 'tax_payment': taxPaid += -value; break;
      case 'transfer': {
        const dst = t.transfer_account_id ? byId.get(t.transfer_account_id) : undefined;
        if (!dst || !isDebtKind(dst.kind)) break;
        const interest = t.interest_portion ?? 0;
        if (interest) addExpense(t, interest, true);
        debtPrincipalPaid += -value - interest;
        break;
      }
      case 'adjustment': break; // balance corrections aren't cash flow
    }
  }
  const grossIncome = personalIncome + businessIncome;
  const taxSetAside = opts.taxSetAside ?? 0;
  return {
    range, personalIncome, businessIncome, grossIncome, taxSetAside, essential, essentialInterest, discretionary, business, businessInterest,
    netCashFlow: grossIncome - taxSetAside - essential - discretionary - business, debtPrincipalPaid, taxPaid,
  };
}
