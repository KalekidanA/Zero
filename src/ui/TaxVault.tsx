// Tax vault pill + modal — PLAN.md 5: quarterly table, "Log estimated payment", the required note and deduction checklist.
import { useState } from 'react';
import { accountGroup } from '../domain/accounts';
import { newTransaction, signedAmount } from '../domain/ledger';
import type { TaxVault, TaxVaultOk } from '../domain/tax';
import type { Account, Transaction } from '../domain/types';
import { isISODate } from '../lib/date';
import { parseDollars } from '../lib/money';
import { centsToInput, dayLabel, money } from './format';
import { btn, btn2, Card, Field, inputCls, Select } from './kit';
import { AccountSelect } from './TransactionForm';
import { saveTransactions } from './txnActions';

export const TAX_NOTE = 'This reserve is calculated on your gross income before deductions so you are never caught short. Your actual tax bill may be lower — review these common deductions with your tax professional before filing:';

function checklist(v: TaxVaultOk): string[] {
  const rate = v.constants.mileageCentsPerMile;
  return [
    `Business mileage (IRS standard rate${rate !== undefined ? ` for ${v.year}: ${rate}¢ per mile` : ` for ${v.year}: not yet published`}) or actual vehicle expenses`,
    'Business share of phone and data',
    'Tolls, parking, platform fees, passenger amenities',
    'Self-employed health insurance',
    'Solo 401(k) / SEP-IRA / IRA contributions',
    'Qualified business income (QBI) deduction',
    'Local BPOL / business license',
  ];
}

export function taxPillText(v: TaxVault | null): string {
  if (!v) return 'Tax vault';
  if (v.status === 'missing') return `Tax vault: ${v.message}`;
  return `Tax vault: ${money(v.ytdReserve)} set aside needed · ${money(v.paid)} paid${v.nextDue ? ` · next due ${dayLabel(v.nextDue.date)}` : ''}`;
}

export function TaxVaultModal({ vault, accounts, asOf, onClose }: { vault: TaxVault; accounts: Account[]; asOf: string; onClose: () => void }) {
  const [logging, setLogging] = useState(false);
  return (
    <div className="fixed inset-0 z-20 overflow-y-auto bg-black/40 p-3" role="dialog" aria-modal="true" aria-label="Tax vault">
      <Card className="mx-auto max-w-lg bg-white">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">Tax vault {vault.year}</h2>
          <button className={btn2} onClick={onClose}>Close</button>
        </div>
        {vault.status === 'missing'
          ? <p className="text-sm text-red-700">{vault.message[0]!.toUpperCase() + vault.message.slice(1)}. Pick a supported tax year in Settings; Zero won’t guess tax numbers.</p>
          : logging
            ? <LogPayment vault={vault} accounts={accounts} asOf={asOf} onDone={() => setLogging(false)} />
            : <VaultBody v={vault} onLog={() => setLogging(true)} />}
      </Card>
    </div>
  );
}

function VaultBody({ v, onLog }: { v: TaxVaultOk; onLog: () => void }) {
  const a = v.annual;
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div><div className="text-xs text-gray-600">Set aside needed</div><div className="font-semibold tabular-nums">{money(v.ytdReserve)}</div></div>
        <div><div className="text-xs text-gray-600">Paid</div><div className="font-semibold tabular-nums">{money(v.paid)}</div></div>
        <div><div className="text-xs text-gray-600">Still to reserve</div><div className="font-semibold tabular-nums">{money(v.unpaid)}</div></div>
      </div>
      <p className="text-xs text-gray-600">
        {money(v.ytdSE)} of 1099/business income so far × reserve rate {(v.rate * 100).toFixed(1)}%.
        {v.nextDue && <> Next due {dayLabel(v.nextDue.date)} ({v.nextDue.label}).</>}
      </p>
      <div className="overflow-x-auto"><table className="w-full text-xs tabular-nums">
        <thead><tr className="text-left text-gray-600 [&>th+th]:pl-2"><th>Window</th><th className="text-right">Income</th><th className="text-right">Reserve</th><th className="text-right">Federal due</th>{v.quarters[0]?.stateDue && <th className="text-right">VA due</th>}</tr></thead>
        <tbody>
          {v.quarters.map((q) => (
            <tr key={q.label} className="border-t whitespace-nowrap [&>td+td]:pl-2">
              <td className="py-1">{q.label.slice(0, 2)}<span className="block text-gray-500">{q.label.slice(3)}</span></td><td className="text-right">{money(q.income)}</td><td className="text-right">{money(q.reserve)}</td>
              <td className="text-right">{shortDue(q.federalDue, v.year)}</td>{q.stateDue && <td className="text-right">{shortDue(q.stateDue, v.year)}</td>}
            </tr>
          ))}
        </tbody>
      </table></div>
      <details className="text-xs text-gray-700">
        <summary className="cursor-pointer">How the rate is worked out (annualized over {v.monthsElapsed.toFixed(1)} months)</summary>
        <div className="mt-1 space-y-0.5">
          <div>Annualized 1099/business {money(a.se)} on top of W-2/personal {money(a.wages)}</div>
          <div>Self-employment tax {money(a.seTax.total)} (Social Security {money(a.seTax.socialSecurity)}, Medicare {money(a.seTax.medicare)}{a.seTax.addlMedicare ? `, additional Medicare ${money(a.seTax.addlMedicare)}` : ''})</div>
          <div>Federal income tax increment {money(a.federal)}</div>
          <div>State increment {money(a.state)} ({a.stateMethod === 'va' ? 'Virginia brackets' : a.stateMethod === 'flat' ? 'your flat state rate' : 'not included'})</div>
          <div>= {money(a.total)} per year</div>
        </div>
      </details>
      {v.stateNote && <p className="text-xs text-amber-800">{v.stateNote}</p>}
      {!v.constants.VERIFIED && <p className="text-xs text-amber-800">The {v.year} tax constants haven’t been verified against IRS / Virginia sources yet.</p>}
      {v.constants.notes.map((n) => <p key={n} className="text-xs text-gray-500">{n}</p>)}
      <button className={btn} onClick={onLog}>Log estimated payment</button>
      <div className="rounded bg-gray-50 p-2 text-xs">
        <p>{TAX_NOTE}</p>
        <ul className="mt-1 list-disc pl-4">{checklist(v).map((c) => <li key={c}>{c}</li>)}</ul>
      </div>
    </div>
  );
}

/** 'Apr 15', or "Jan 15 '27" when the due date falls in the next year. */
function shortDue(d: string, year: number): string {
  const label = dayLabel(d).replace(/, \d{4}$/, '');
  return Number(d.slice(0, 4)) === year ? label : `${label} ’${d.slice(2, 4)}`;
}

const JURISDICTIONS = [['federal', 'Federal (IRS 1040-ES)'], ['state', 'State']] as const;

function LogPayment({ vault, accounts, asOf, onDone }: { vault: TaxVaultOk; accounts: Account[]; asOf: string; onDone: () => void }) {
  const cash = accounts.filter((a) => accountGroup(a.kind) === 'Cash');
  const [accountId, setAccountId] = useState(cash[0]?.id ?? '');
  const [amountText, setAmountText] = useState(centsToInput(vault.unpaid || undefined));
  const [date, setDate] = useState(asOf);
  const [jur, setJur] = useState<'federal' | 'state'>('federal');
  const acct = cash.find((a) => a.id === accountId);
  const amount = parseDollars(amountText);
  const ok = !!acct && amount !== null && amount > 0 && isISODate(date);
  const save = () => {
    if (!ok) return;
    const state = vault.annual.stateMethod === 'va' ? 'Virginia 760ES' : 'State estimated tax';
    const t: Transaction = newTransaction({
      account_id: acct.id, date, type: 'tax_payment', amount: signedAmount('tax_payment', acct.kind, amount),
      merchant: jur === 'federal' ? 'IRS 1040-ES' : state, category: 'Estimated tax', is_business: acct.is_business,
      tax_year: vault.year, tax_jurisdiction: jur,
    });
    saveTransactions([t]);
    onDone();
  };
  if (cash.length === 0) return <p className="text-sm">Add a checking, savings or cash account first. <button className="underline" onClick={onDone}>Back</button></p>;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Log estimated payment for {vault.year}</h3>
      <Field label="Paid from"><AccountSelect accounts={cash} value={accountId} onChange={setAccountId} /></Field>
      <Field label="Paid to"><Select value={jur} onChange={setJur} options={JURISDICTIONS} /></Field>
      <Field label="Amount ($)"><input className={inputCls} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} /></Field>
      <Field label="Date"><input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="flex gap-2">
        <button className={btn} disabled={!ok} onClick={save}>Save payment</button>
        <button className={btn2} onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
