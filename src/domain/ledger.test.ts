import { describe, expect, it } from 'vitest';
import { fixture } from './fixtures';
import {
  balanceEffects, currentBalances, enteredMagnitude, filterTransactions, newTransaction, payDebtTransactions,
  signedAmount, suggestedDebtPayment, suggestInterestPortion, validateTransaction, withCurrentBalances,
} from './ledger';

describe('balance sign rule (PLAN §2)', () => {
  const f = fixture();
  const byId = new Map(f.accounts.map((a) => [a.id, a]));

  it('card purchase raises the card balance; card payment lowers both checking and the card', () => {
    const pay = newTransaction({ account_id: f.checking.id, transfer_account_id: f.card.id, date: '2026-10-20', type: 'transfer', amount: -50_000 });
    expect(balanceEffects(pay, byId)).toEqual([{ account_id: f.checking.id, delta: -50_000 }, { account_id: f.card.id, delta: -50_000 }]);
  });
  it('loan payment lowers the loan by principal only', () => {
    const pay = newTransaction({ account_id: f.checking.id, transfer_account_id: f.auto.id, date: '2026-10-10', type: 'transfer', amount: -30_422, interest_portion: 5_000 });
    expect(balanceEffects(pay, byId)[1]).toEqual({ account_id: f.auto.id, delta: -25_422 });
  });
  it('asset → asset transfer mirrors; cash advance raises card and checking', () => {
    const sav = newTransaction({ account_id: f.checking.id, transfer_account_id: f.savings.id, date: '2026-10-12', type: 'transfer', amount: -100_000 });
    expect(balanceEffects(sav, byId)[1]).toEqual({ account_id: f.savings.id, delta: 100_000 });
    const adv = newTransaction({ account_id: f.card.id, transfer_account_id: f.checking.id, date: '2026-10-12', type: 'transfer', amount: 20_000 });
    expect(balanceEffects(adv, byId)[1]).toEqual({ account_id: f.checking.id, delta: 20_000 });
  });

  it('current balance = snapshot + txns after snapshot_date and on/before asOf (hand-checked)', () => {
    const b = currentBalances(f.accounts, f.txns, '2026-10-31');
    expect(b.get(f.checking.id)).toBe(800_812); // 5000 + 6000 − 1200 − 500 − 304.22 − 1000 + 12.34
    expect(b.get(f.card.id)).toBe(102_000); // 1000 + 400 + 150 − 50 + 20 − 500
    expect(b.get(f.auto.id)).toBe(974_578); // 10000 − 254.22
    expect(b.get(f.savings.id)).toBe(300_000);
    expect(b.get(f.biz.id)).toBe(240_000); // 1000 + 2500 − 300 − 800
    expect(b.get(f.roth.id)).toBe(500_000);
    expect(currentBalances(f.accounts, f.txns, '2026-11-02').get(f.checking.id)).toBe(800_812 - 99_900);
  });
  it('withCurrentBalances re-bases without mutating', () => {
    const r = withCurrentBalances(f.accounts, f.txns, '2026-10-31');
    expect(r.find((a) => a.id === f.card.id)).toMatchObject({ balance_snapshot: 102_000, snapshot_date: '2026-10-31' });
    expect(f.card.balance_snapshot).toBe(100_000);
  });

  it('signedAmount / enteredMagnitude round-trip by account kind', () => {
    expect(signedAmount('expense', 'checking', 1_000)).toBe(-1_000);
    expect(signedAmount('expense', 'credit_card', 1_000)).toBe(1_000);
    expect(signedAmount('expense', 'credit_card', -1_000)).toBe(-1_000); // refund
    expect(signedAmount('income', 'checking', 1_000)).toBe(1_000);
    expect(signedAmount('interest_charge', 'credit_card', 500)).toBe(500);
    expect(signedAmount('transfer', 'checking', 500)).toBe(-500);
    expect(signedAmount('adjustment', 'credit_card', -500)).toBe(-500);
    for (const type of ['income', 'expense', 'transfer', 'interest_charge', 'tax_payment', 'adjustment'] as const)
      for (const kind of ['checking', 'credit_card'] as const)
        expect(enteredMagnitude({ type, amount: signedAmount(type, kind, 1_234) }, kind)).toBe(1_234);
  });

  it('validates transfers, amounts and interest portion', () => {
    const base = newTransaction({ account_id: f.checking.id, date: '2026-10-01', type: 'transfer', amount: -100 });
    expect(validateTransaction(base, byId)).toContain('A transfer needs a “to” account.');
    expect(validateTransaction({ ...base, transfer_account_id: f.checking.id }, byId)).toContain('Transfer accounts must differ.');
    expect(validateTransaction({ ...base, transfer_account_id: f.auto.id, interest_portion: 200 }, byId)).toContain('Interest portion can’t exceed the payment.');
    expect(validateTransaction({ ...base, amount: 0, transfer_account_id: f.auto.id }, byId)).toContain('Amount can’t be $0.');
    expect(validateTransaction({ ...base, transfer_account_id: f.auto.id }, byId)).toEqual([]);
  });

  it('interest split: loans use balance × APR/12; cards get 0', () => {
    expect(suggestInterestPortion(f.auto, 1_000_000, 30_422, '2026-10-10')).toBe(5_000);
    expect(suggestInterestPortion(f.auto, 1_000_000, 1_000, '2026-10-10')).toBe(1_000); // capped at payment
    expect(suggestInterestPortion(f.card, 100_000, 5_000, '2026-10-10')).toBe(0);
  });

  it('suggested payment: card planned payment, loan P&I', () => {
    expect(suggestedDebtPayment({ ...f.card, planned_payment: 25_000 }, '2026-10-05')).toBe(25_000);
    expect(suggestedDebtPayment(f.auto, '2026-10-05')).toBe(30_422);
    expect(suggestedDebtPayment({ ...f.card, balance_snapshot: 0 }, '2026-10-05')).toBe(0);
  });

  it('pay-a-debt builds a transfer (+ escrow expense for mortgages)', () => {
    const mort = { ...f.auto, id: 'm', kind: 'mortgage' as const, name: 'Mortgage' };
    let k = 0;
    const [tr, esc] = payDebtTransactions({ from: f.checking, debt: mort, date: '2026-10-01', payment: 126_414, interestPortion: 108_333, escrow: 41_200 }, f.NOW, () => `p${++k}`);
    expect(tr).toMatchObject({ type: 'transfer', amount: -126_414, transfer_account_id: 'm', interest_portion: 108_333 });
    expect(esc).toMatchObject({ type: 'expense', amount: -41_200, is_essential: true, category: 'Housing: escrow' });
    const [card] = payDebtTransactions({ from: f.checking, debt: f.card, date: '2026-10-01', payment: 5_000, interestPortion: 99 });
    expect(card!.interest_portion).toBeUndefined();
  });

  it('filters by search, type and account (transfers match both sides), newest first', () => {
    expect(filterTransactions(f.txns, { search: 'diner' }).map((t) => t.date)).toEqual(['2026-10-06', '2026-10-04']);
    expect(filterTransactions(f.txns, { accountId: f.card.id }).length).toBe(5);
    expect(filterTransactions(f.txns, { type: 'tax_payment' }).length).toBe(1);
    expect(filterTransactions(f.txns, {}).some((t) => t.deleted_at)).toBe(false);
  });
});
