// "Pay a debt": a transfer from cash to a card/loan with the interest split auto-filled (PLAN.md 2, 8 Tab 1).
import { useMemo, useState } from 'react';
import { accountGroup, isDebtKind, isLoanKind } from '../domain/accounts';
import { payDebtTransactions, suggestedDebtPayment, suggestInterestPortion } from '../domain/ledger';
import type { Account, Transaction } from '../domain/types';
import { isISODate, today } from '../lib/date';
import { parseDollars } from '../lib/money';
import { centsToInput, money } from './format';
import { btn, btn2, Field, inputCls } from './kit';
import { AccountSelect } from './TransactionForm';

export function PayDebtForm({ accounts, onSave, onCancel, initialDebtId }: {
  /** Accounts with current balances. */
  accounts: Account[];
  onSave: (txns: Transaction[]) => void;
  onCancel: () => void;
  initialDebtId?: string;
}) {
  const debts = useMemo(() => accounts.filter((a) => isDebtKind(a.kind) && a.balance_snapshot > 0), [accounts]);
  const sources = useMemo(() => accounts.filter((a) => accountGroup(a.kind) === 'Cash'), [accounts]);
  const [date, setDate] = useState(today());
  const [debtId, setDebtId] = useState(initialDebtId ?? debts[0]?.id ?? '');
  const debt = debts.find((a) => a.id === debtId);
  const [fromId, setFromId] = useState(() => sources.find((s) => s.is_business === (debt?.is_business ?? false))?.id ?? sources[0]?.id ?? '');
  const from = sources.find((a) => a.id === fromId);
  const [amountText, setAmountText] = useState(debt ? centsToInput(suggestedDebtPayment(debt, date)) : '');
  const [interestText, setInterestText] = useState<string | null>(null); // null = auto
  const [withEscrow, setWithEscrow] = useState(true);

  const payment = parseDollars(amountText);
  const loan = !!debt && isLoanKind(debt.kind);
  const autoInterest = debt && payment !== null ? suggestInterestPortion(debt, debt.balance_snapshot, payment, date) : 0;
  const interest = interestText === null ? autoInterest : parseDollars(interestText);
  const escrow = debt?.escrow_monthly && withEscrow ? debt.escrow_monthly : 0;
  const err = !debt ? 'No debts with a balance.' : !from ? 'Add a checking or savings account first.'
    : payment === null || payment <= 0 ? 'Enter the payment amount.' : !isISODate(date) ? 'Pick a date.'
    : interest === null || interest < 0 || interest > payment ? 'Interest must be between $0 and the payment.' : null;

  const pickDebt = (id: string) => {
    setDebtId(id);
    const d = debts.find((a) => a.id === id);
    if (d) {
      setAmountText(centsToInput(suggestedDebtPayment(d, date)));
      const src = sources.find((x) => x.is_business === d.is_business);
      if (src) setFromId(src.id);
    }
    setInterestText(null);
  };

  return (
    <div className="space-y-3">
      <Field label="Debt"><AccountSelect accounts={debts} value={debtId} onChange={pickDebt} /></Field>
      {debt && <p className="text-xs text-gray-600">Balance now {money(debt.balance_snapshot)}.</p>}
      <Field label="Pay from"><AccountSelect accounts={sources} value={fromId} onChange={setFromId} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={loan ? 'Payment, principal + interest ($)' : 'Payment ($)'}>
          <input className={inputCls} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </Field>
        <Field label="Date"><input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {loan && (
        <Field label="Interest portion ($)" hint="Auto-filled from the balance × APR / 12. Edit it to match your statement.">
          <div className="flex gap-2">
            <input className={inputCls} inputMode="decimal" value={interestText ?? centsToInput(autoInterest)} onChange={(e) => setInterestText(e.target.value)} />
            {interestText !== null && <button type="button" className={btn2} onClick={() => setInterestText(null)}>Auto</button>}
          </div>
        </Field>
      )}
      {loan && payment !== null && interest !== null && interest <= payment && (
        <p className="text-xs text-gray-600">{money(interest)} interest (an expense) · {money(payment - interest)} principal (lowers the balance)</p>
      )}
      {!loan && debt && <p className="text-xs text-gray-600">Card payments are transfers, not expenses. Card interest is logged separately as an interest charge.</p>}
      {debt?.escrow_monthly ? (
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={withEscrow} onChange={(e) => setWithEscrow(e.target.checked)} /> Also pay escrow {money(debt.escrow_monthly)} (taxes and insurance, an essential expense)</label>
      ) : null}
      {err && amountText.trim() !== '' && <p className="text-xs text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button className={btn} disabled={!!err} onClick={() => debt && from && payment !== null && interest !== null &&
          onSave(payDebtTransactions({ from, debt, date, payment, interestPortion: interest, escrow }))}>Save payment</button>
        <button className={btn2} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
