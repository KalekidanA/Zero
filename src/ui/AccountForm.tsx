// Add / edit an account. Inputs are strings; conversion uses lib parsers (no float money math).
import { useState } from 'react';
import { isDebtKind, isLoanKind, KIND_LABELS, validateAccount } from '../domain/accounts';
import type { Account, AccountKind, MinPaymentRule } from '../domain/types';
import { parseDollars } from '../lib/money';
import { isISODate } from '../lib/date';
import { parsePercent, rateToInput } from '../lib/rate';
import { centsToInput } from './format';
import { Affix, affixInputCls, btn, btn2, Field, formGrid, inputCls, Select } from './kit';

const KINDS = (Object.keys(KIND_LABELS) as AccountKind[]).map((k) => [k, KIND_LABELS[k]] as const);
type RuleType = MinPaymentRule['type'] | 'default';

export function AccountForm({ initial, onSave, onCancel }: { initial: Account; onSave: (a: Account) => void; onCancel: () => void }) {
  const r = initial.min_rule;
  const [f, setF] = useState({
    name: initial.name, institution: initial.institution, kind: initial.kind, is_business: initial.is_business,
    balance: centsToInput(initial.balance_snapshot), snapshot_date: initial.snapshot_date,
    apr: rateToInput(initial.apr), credit_limit: centsToInput(initial.credit_limit),
    statement_day: initial.statement_day?.toString() ?? '', due_day: initial.due_day?.toString() ?? '',
    promo_apr: rateToInput(initial.promo_apr), promo_end_date: initial.promo_end_date ?? '',
    rule: (r?.type ?? 'default') as RuleType,
    rule_percent: r && r.type !== 'fixed' ? rateToInput(r.percent) : '1',
    rule_floor: r && r.type !== 'fixed' ? centsToInput(r.floor) : '25.00',
    rule_amount: r?.type === 'fixed' ? centsToInput(r.amount) : '',
    planned: centsToInput(initial.planned_payment),
    original_principal: centsToInput(initial.original_principal), term_months: initial.term_months?.toString() ?? '',
    first_payment_date: initial.first_payment_date ?? '', scheduled_payment: centsToInput(initial.scheduled_payment),
    escrow: centsToInput(initial.escrow_monthly), extra: centsToInput(initial.extra_principal_monthly),
    priority: initial.custom_priority?.toString() ?? '',
  });
  const [errors, setErrors] = useState<string[]>([]);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const txt = (k: keyof typeof f, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className={inputCls} value={f[k] as string} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} {...props} />
  );
  const affixed = (k: keyof typeof f, a: { prefix?: string; suffix?: string }, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Affix {...a}><input className={affixInputCls} value={f[k] as string} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} {...props} /></Affix>
  );
  const dollars = (k: keyof typeof f, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => affixed(k, { prefix: '$' }, { inputMode: 'decimal', ...props });
  const percent = (k: keyof typeof f, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => affixed(k, { suffix: '%' }, { inputMode: 'decimal', ...props });

  const debt = isDebtKind(f.kind);
  const card = f.kind === 'credit_card';
  const loan = isLoanKind(f.kind);

  const save = () => {
    const errs: string[] = [];
    const money = (s: string, label: string): number | undefined => {
      if (!s.trim()) return undefined;
      const c = parseDollars(s);
      if (c === null) errs.push(`${label}: not a dollar amount.`);
      return c ?? undefined;
    };
    const rate = (s: string, label: string) => {
      if (!s.trim()) return undefined;
      const v = parsePercent(s);
      if (v === null) errs.push(`${label}: not a percent.`);
      return v ?? undefined;
    };
    const int = (s: string, label: string) => {
      if (!s.trim()) return undefined;
      const n = Number(s);
      if (!Number.isInteger(n)) errs.push(`${label}: whole number only.`);
      return Number.isInteger(n) ? n : undefined;
    };
    const date = (s: string, label: string) => {
      if (!s.trim()) return undefined;
      if (!isISODate(s)) errs.push(`${label}: invalid date.`);
      return s;
    };
    let min_rule: MinPaymentRule | undefined;
    if (card && f.rule !== 'default') {
      if (f.rule === 'fixed') min_rule = { type: 'fixed', amount: money(f.rule_amount, 'Fixed minimum') ?? 0 };
      else min_rule = { type: f.rule, percent: rate(f.rule_percent, 'Minimum %') ?? 0, floor: money(f.rule_floor, 'Minimum floor') ?? 0 };
    }
    // Start from initial so fields this form doesn't show are kept; then clear kind-specific ones.
    const a: Account = {
      id: initial.id, updated_at: initial.updated_at, ...(initial.deleted_at ? { deleted_at: initial.deleted_at } : {}),
      name: f.name.trim(), institution: f.institution.trim(), kind: f.kind, is_business: f.is_business,
      balance_snapshot: money(f.balance, 'Balance') ?? 0, snapshot_date: f.snapshot_date,
    };
    const opt = <K extends keyof Account>(k: K, v: Account[K] | undefined) => { if (v !== undefined) a[k] = v; };
    if (debt) { opt('apr', rate(f.apr, 'APR')); opt('custom_priority', int(f.priority, 'Priority')); }
    if (card) {
      opt('credit_limit', money(f.credit_limit, 'Credit limit'));
      opt('statement_day', int(f.statement_day, 'Statement day'));
      opt('due_day', int(f.due_day, 'Due day'));
      opt('promo_apr', rate(f.promo_apr, 'Promo APR'));
      opt('promo_end_date', date(f.promo_end_date, 'Promo end'));
      opt('min_rule', min_rule);
      opt('planned_payment', money(f.planned, 'Planned payment'));
    }
    if (loan) {
      opt('original_principal', money(f.original_principal, 'Original principal'));
      opt('term_months', int(f.term_months, 'Term'));
      opt('first_payment_date', date(f.first_payment_date, 'First payment date'));
      opt('scheduled_payment', money(f.scheduled_payment, 'Scheduled payment'));
      opt('extra_principal_monthly', money(f.extra, 'Extra principal'));
      opt('due_day', int(f.due_day, 'Due day'));
      if (f.kind === 'mortgage') opt('escrow_monthly', money(f.escrow, 'Escrow'));
    }
    const all = [...errs, ...validateAccount(a)];
    setErrors(all);
    if (all.length === 0) onSave(a);
  };

  return (
    <div className="space-y-3">
      <div className={formGrid}>
        <Field label="Name">{txt('name', { autoFocus: true })}</Field>
        <Field label="Institution">{txt('institution')}</Field>
        <Field label="Type"><Select value={f.kind} onChange={set('kind')} options={KINDS} /></Field>
        <label className="flex items-center gap-2 text-sm sm:items-end sm:pb-2"><input type="checkbox" checked={f.is_business} onChange={(e) => set('is_business')(e.target.checked)} /> Business account</label>
        <Field label={debt ? 'Amount owed' : 'Balance'}>{dollars('balance')}</Field>
        <Field label="Balance as of" hint="End of this day. Only transactions dated after it change the balance.">{txt('snapshot_date', { type: 'date' })}</Field>
        {debt && <Field label="APR">{percent('apr', { placeholder: '24.99' })}</Field>}
        {debt && <Field label="Custom priority" hint="1 = pay first (Custom strategy)">{txt('priority', { inputMode: 'numeric' })}</Field>}
      </div>
      {card && (
        <div className={formGrid}>
          <Field label="Credit limit">{dollars('credit_limit')}</Field>
          <Field label="Planned monthly payment">{dollars('planned')}</Field>
          <Field label="Statement day (1–28)">{txt('statement_day', { inputMode: 'numeric' })}</Field>
          <Field label="Due day (1–28)">{txt('due_day', { inputMode: 'numeric' })}</Field>
          <Field label="Promo APR">{percent('promo_apr')}</Field>
          <Field label="Promo ends">{txt('promo_end_date', { type: 'date' })}</Field>
          <Field label="Minimum payment rule">
            <Select value={f.rule} onChange={set('rule')} options={[['default', 'Not sure (1% + interest, $25)'], ['percent_plus_interest', '% of balance + interest'], ['percent', '% of balance'], ['fixed', 'Fixed amount']]} />
          </Field>
          {f.rule === 'fixed' && <Field label="Fixed minimum">{dollars('rule_amount')}</Field>}
          {(f.rule === 'percent' || f.rule === 'percent_plus_interest') && (
            <>
              <Field label="Percent">{percent('rule_percent')}</Field>
              <Field label="Floor">{dollars('rule_floor')}</Field>
            </>
          )}
        </div>
      )}
      {loan && (
        <div className={formGrid}>
          <Field label="Original principal">{dollars('original_principal')}</Field>
          <Field label="Term (months)">{txt('term_months', { inputMode: 'numeric' })}</Field>
          <Field label="First payment date">{txt('first_payment_date', { type: 'date' })}</Field>
          <Field label="Monthly P&I" hint="Leave blank to compute">{dollars('scheduled_payment')}</Field>
          <Field label="Extra principal / month">{dollars('extra')}</Field>
          <Field label="Due day (1–28)">{txt('due_day', { inputMode: 'numeric' })}</Field>
          {f.kind === 'mortgage' && <Field label="Escrow / month" hint="Taxes + insurance">{dollars('escrow')}</Field>}
        </div>
      )}
      {errors.length > 0 && <ul className="list-disc pl-5 text-sm text-red-700">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex gap-2">
        <button className={btn} onClick={save}>Save</button>
        <button className={btn2} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
