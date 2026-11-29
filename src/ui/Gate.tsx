// Gate 0 — PLAN.md 8: profile picker / create → unlock → legal disclaimer → quick setup → demo / empty / import .zero.
import { useState, type FormEvent } from 'react';
import { actions, useApp } from '../app';
import { buildDemoData } from '../domain/demo';
import { LEGAL_TEXT, TERMS_VERSION } from '../domain/legal';
import type { FilingStatus, IncomeType, Profile, StatementPeriod } from '../domain/types';
import { defaultEmergencyFundMonths, DEFAULT_SORT_KEY, DEFAULT_STARTER_BUFFER_TARGET } from '../domain/types';
import { parseISODate, today } from '../lib/date';
import { DecryptError } from '../services/crypto';
import { ImportBackup } from './Backup';
import { btn, btn2, Field, inputCls, Select } from './kit';
import { FILING_STATUSES, INCOME_TYPES, STATEMENT_PERIODS } from './options';

// The header already shows "Zero" once unlocked (legal + setup), so the brand line only shows while locked.
const Shell = ({ title, children }: { title: string; children: React.ReactNode }) => {
  const locked = useApp((s) => s.status !== 'unlocked');
  return (
  <div className="mx-auto w-full max-w-md p-4">
    {locked && <h1 className="mb-1 mt-6 text-3xl font-bold tracking-tight">Zero</h1>}
    {locked && <p className="mb-6 text-sm text-gray-600">Private money tracker. Everything stays on this device.</p>}
    <h2 className="mb-4 text-xl font-semibold">{title}</h2>
    {children}
  </div>
  );
};

export function ProfilePicker() {
  const profiles = useApp((s) => s.profiles);
  const [creating, setCreating] = useState(profiles.length === 0);
  if (creating) return <CreateProfile onCancel={profiles.length ? () => setCreating(false) : undefined} />;
  return (
    <Shell title="Choose a profile">
      <ul className="space-y-2">
        {profiles.map((p) => (
          <li key={p.id}>
            <button className={`${btn2} w-full text-left`} onClick={() => void actions.selectProfile(p.id)}>{p.display_name}</button>
          </li>
        ))}
      </ul>
      <button className={`${btn} mt-4`} onClick={() => setCreating(true)}>Create profile</button>
    </Shell>
  );
}

function CreateProfile({ onCancel }: { onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const problem = !name.trim() ? 'Enter a profile name.'
    : pass.length < 8 ? 'Passphrase must be at least 8 characters.'
    : pass !== pass2 ? 'Passphrases don’t match.'
    : !ack ? 'Tick the box to confirm you understand.' : '';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) return setErr(problem);
    setBusy(true);
    try { await actions.createProfile(name, pass); } catch (x) { setErr(String(x)); setBusy(false); }
  };
  return (
    <Shell title="Create profile">
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Profile name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Passphrase" hint="Use a long phrase you will remember. 8+ characters."><input className={inputCls} type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
        <Field label="Confirm passphrase"><input className={inputCls} type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} /></Field>
        <div className="rounded border border-amber-400 bg-amber-50 p-3 text-sm">
          <strong>There is no password recovery.</strong> Your data is encrypted on this device with this passphrase. If you forget it, nobody — including us — can get your data back. Export a backup regularly.
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I understand a forgotten passphrase means my data is lost.</label>
        {err && <p className="text-sm text-red-700">{err}</p>}
        <div className="flex gap-2">
          <button className={btn} disabled={busy}>{busy ? 'Creating…' : 'Create profile'}</button>
          {onCancel && <button type="button" className={btn2} onClick={onCancel}>Back</button>}
        </div>
      </form>
    </Shell>
  );
}

export function Unlock() {
  const profiles = useApp((s) => s.profiles);
  const profileId = useApp((s) => s.profileId);
  const p = profiles.find((x) => x.id === profileId);
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await actions.unlock(profileId!, pass);
    } catch (x) {
      setErr(x instanceof DecryptError ? 'Wrong passphrase, or the saved data is damaged. Nothing was changed.' : String(x));
      setBusy(false);
    }
  };
  return (
    <Shell title={`Unlock ${p?.display_name ?? ''}`}>
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Passphrase"><input className={inputCls} type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus /></Field>
        {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
        <div className="flex gap-2">
          <button className={btn} disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
          <button type="button" className={btn2} onClick={() => void actions.selectProfile(null)}>Switch profile</button>
        </div>
      </form>
    </Shell>
  );
}

export function Legal() {
  const [ok, setOk] = useState(false);
  const accept = () => actions.update((d) => {
    const ts = new Date().toISOString();
    return { ...d, consent: { id: d.consent?.id ?? globalThis.crypto.randomUUID(), updated_at: ts, terms_version: TERMS_VERSION, accepted_at: ts } };
  });
  return (
    <Shell title="Before you start">
      <div className="space-y-2 rounded border border-gray-200 p-3 text-sm text-gray-800">
        {LEGAL_TEXT.map((t, i) => <p key={i}>{t}</p>)}
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I have read and agree to the above.</label>
      <button className={`${btn} mt-3`} disabled={!ok} onClick={accept}>I Agree &amp; Continue</button>
      <p className="mt-2 text-xs text-gray-500">Terms version {TERMS_VERSION}</p>
    </Shell>
  );
}

export function Setup() {
  const profiles = useApp((s) => s.profiles);
  const profileId = useApp((s) => s.profileId);
  const [name, setName] = useState(profiles.find((p) => p.id === profileId)?.display_name ?? '');
  const [income, setIncome] = useState<IncomeType>('w2');
  const [filing, setFiling] = useState<FilingStatus>('single');
  const [state, setState] = useState('VA');
  const [period, setPeriod] = useState<StatementPeriod>('monthly');
  const [importing, setImporting] = useState(false);

  const finish = (demo: boolean) => {
    const t = today();
    const ts = new Date().toISOString();
    const base: Profile = {
      id: globalThis.crypto.randomUUID(), updated_at: ts, display_name: name.trim() || 'Me', income_type: income,
      filing_status: filing, state_code: state.trim().toUpperCase() || 'VA', statement_period: period,
      tax_year: parseISODate(t).y, debt_strategy: 'avalanche', account_sort: DEFAULT_SORT_KEY,
    };
    actions.update((d) => {
      if (!demo) {
        return {
          ...d, profile: base,
          wealth: { id: globalThis.crypto.randomUUID(), updated_at: ts, starter_buffer_target: DEFAULT_STARTER_BUFFER_TARGET, starter_buffer_user_set: false, emergency_fund_months: defaultEmergencyFundMonths(income), has_education_goal: false },
        };
      }
      const demoData = buildDemoData(t, base);
      return { ...d, ...demoData, accounts: [...d.accounts, ...demoData.accounts], transactions: [...d.transactions, ...demoData.transactions] };
    });
  };

  return (
    <Shell title="Quick setup">
      <div className="space-y-3">
        <Field label="Your name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Income type"><Select value={income} onChange={setIncome} options={INCOME_TYPES} /></Field>
        <Field label="Filing status"><Select value={filing} onChange={setFiling} options={FILING_STATUSES} /></Field>
        <Field label="State" hint="Two-letter code"><input className={inputCls} value={state} maxLength={2} onChange={(e) => setState(e.target.value)} /></Field>
        <Field label="Statement period"><Select value={period} onChange={setPeriod} options={STATEMENT_PERIODS} /></Field>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <button className={btn} onClick={() => finish(false)}>Start empty</button>
        <button className={btn2} onClick={() => finish(true)}>Load demo data</button>
        <p className="text-xs text-gray-500">Demo: a 1099 rideshare driver with checking, savings, 3 cards, an auto loan, a mortgage and a Roth IRA. It sets income type to 1099.</p>
        <button className={btn2} onClick={() => setImporting(!importing)}>Import .zero</button>
        {importing && (
          <div className="rounded border border-gray-200 p-2">
            <p className="mb-2 text-xs text-gray-500">Load a backup exported from Zero (e.g. from your other device). It fills this new profile.</p>
            <ImportBackup replaceOnly />
          </div>
        )}
      </div>
    </Shell>
  );
}
