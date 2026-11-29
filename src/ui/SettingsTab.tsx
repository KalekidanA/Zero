// Tab 4: profile, milestones, backup (.zero export/import), category rules, storage status, lock / switch, delete profile.
import { setStarterTarget } from './profileActions';
import { useEffect, useState } from 'react';
import { BudgetSection } from './Budget';
import { actions, useApp } from '../app';
import type { Profile, WealthConfig, WealthStage } from '../domain/types';
import { STAGE_NAMES, wealthOrDefault } from '../domain/wealthEngine';
import { TAX_CONSTANTS } from '../domain/tax';
import { isISODate, today } from '../lib/date';
import { parsePercent, rateToInput } from '../lib/rate';
import { parseDollars } from '../lib/money';
import { centsToInput } from './format';
import { BackupCard } from './Backup';
import { CategoryRules } from './CategoryRules';
import { btn, btn2, btnDanger, Card, Field, inputCls, Select } from './kit';
import { FILING_STATUSES, INCOME_TYPES, STATEMENT_PERIODS } from './options';

export function SettingsTab({ focus }: { focus?: string } = {}) {
  useEffect(() => { if (focus) document.getElementById(focus)?.scrollIntoView(); }, [focus]);
  const profile = useApp((s) => s.data?.profile ?? null);
  const persistence = useApp((s) => s.storagePersistence);
  const profileId = useApp((s) => s.profileId);
  const entry = useApp((s) => s.profiles.find((p) => p.id === s.profileId));
  const consent = useApp((s) => s.data?.consent ?? null);
  const setP = (patch: Partial<Profile>) =>
    actions.update((d) => (d.profile ? { ...d, profile: { ...d.profile, ...patch, updated_at: new Date().toISOString() } } : d));

  return (
    <div className="space-y-4">
      {profile && (
        <Card>
          <h2 className="mb-2 font-medium">Profile</h2>
          <div className="space-y-3">
            <Field label="Name"><input className={inputCls} defaultValue={profile.display_name} onBlur={(e) => e.target.value.trim() && e.target.value !== profile.display_name && setP({ display_name: e.target.value.trim() })} /></Field>
            <Field label="Income type"><Select value={profile.income_type} onChange={(v) => setP({ income_type: v })} options={INCOME_TYPES} /></Field>
            <Field label="Filing status"><Select value={profile.filing_status} onChange={(v) => setP({ filing_status: v })} options={FILING_STATUSES} /></Field>
            <Field label="State"><input className={inputCls} maxLength={2} defaultValue={profile.state_code} onBlur={(e) => e.target.value.trim() && setP({ state_code: e.target.value.trim().toUpperCase() })} /></Field>
            <Field label="Tax year" hint="The year the tax vault reserves for.">
              <Select value={String(profile.tax_year)} onChange={(v) => setP({ tax_year: Number(v) })} options={taxYearOptions(profile.tax_year)} />
            </Field>
            <Field label="Flat state tax rate (%)" hint={profile.state_code === 'VA' ? 'Leave blank to use Virginia brackets.' : 'Only Virginia brackets are built in; enter your state’s rate to include state tax.'}>
              <input className={inputCls} inputMode="decimal" defaultValue={rateToInput(profile.state_flat_rate_override)}
                onBlur={(e) => { const r = parsePercent(e.target.value); setP({ state_flat_rate_override: r ?? undefined }); }} />
            </Field>
            <Field label="Statement period"><Select value={profile.statement_period} onChange={(v) => setP({ statement_period: v })} options={STATEMENT_PERIODS} /></Field>
            <Field label="Bi-weekly start date" hint="Any payday; bi-weekly statements run in 14-day windows from it.">
              <input className={inputCls} type="date" defaultValue={profile.biweekly_anchor_date ?? ''} onBlur={(e) => setP({ biweekly_anchor_date: isISODate(e.target.value) ? e.target.value : undefined })} />
            </Field>
            <Field label="Essential spending per month ($)" hint="Used for the safety-net goal until 3 months of transactions exist.">
              <input className={inputCls} inputMode="decimal" defaultValue={centsToInput(profile.essential_monthly_estimate)} onBlur={(e) => { const c = parseDollars(e.target.value); setP({ essential_monthly_estimate: c !== null && c >= 0 ? c : undefined }); }} />
            </Field>
          </div>
        </Card>
      )}
      {profile && <div id="budget" className="scroll-mt-20"><BudgetSection /></div>}
      {profile && <WealthSettings income={profile.income_type} />}
      <BackupCard />
      <CategoryRules />
      <Card>
        <h2 className="mb-1 font-medium">Storage</h2>
        <p className="text-sm">
          {persistence === 'persistent' ? 'Storage: persistent ✓'
            : 'Storage may be cleared by the browser — install Zero to your Home Screen and export backups.'}
        </p>
        <p className="mt-1 text-xs text-gray-500">Data is encrypted on this device only. Export a .zero backup to keep a copy or move to another device.</p>
        {consent && <p className="mt-1 text-xs text-gray-500">Terms {consent.terms_version} accepted {consent.accepted_at.slice(0, 10)}.</p>}
      </Card>
      <Card>
        <div className="flex gap-2">
          <button className={btn} onClick={() => void actions.lock()}>Lock now</button>
          <button className={btn2} onClick={() => void actions.selectProfile(null)}>Switch profile</button>
        </div>
      </Card>
      {profileId && entry && <DeleteProfile id={profileId} name={entry.display_name} />}
    </div>
  );
}

function DeleteProfile({ id, name }: { id: string; name: string }) {
  const [typed, setTyped] = useState('');
  return (
    <Card className="border-red-300">
      <h2 className="mb-1 font-medium text-red-800">Delete profile</h2>
      <p className="text-sm">This permanently erases all of “{name}”’s data on this device. Type the profile name to confirm.</p>
      <input className={`${inputCls} mt-2`} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type profile name to confirm" />
      <button className={`${btnDanger} mt-2`} disabled={typed !== name} onClick={() => void actions.deleteProfile(id)}>Delete “{name}” forever</button>
    </Card>
  );
}

/** Years with constants, plus the current and selected year (shown as missing rather than hidden). */
function taxYearOptions(selected: number) {
  const years = new Set([...Object.keys(TAX_CONSTANTS).map(Number), Number(today().slice(0, 4)), selected]);
  return [...years].sort((a, b) => a - b).map((y) => [String(y), TAX_CONSTANTS[y] ? String(y) : `${y} (constants missing)`] as const);
}

const STAGE_OPTIONS = [['auto', 'Automatic'], ...([1, 2, 3, 4, 5, 6, 7] as const).map((n) => [String(n), `${n}. ${STAGE_NAMES[n]}`] as const)] as const;

function WealthSettings({ income }: { income: Profile['income_type'] }) {
  const saved = useApp((s) => s.data?.wealth ?? null);
  const w = wealthOrDefault(saved, income);
  const setW = (patch: Partial<WealthConfig>) =>
    actions.update((d) => ({ ...d, wealth: { ...wealthOrDefault(d.wealth, income), ...patch, id: d.wealth?.id ?? globalThis.crypto.randomUUID(), updated_at: new Date().toISOString() } }));
  return (
    <Card>
      <h2 className="mb-2 font-medium">Milestones</h2>
      <div className="space-y-3">
        <Field label="Starter emergency fund ($)" hint="Default $1,000. Also editable on Today.">
          <input key={w.starter_buffer_target} className={inputCls} inputMode="decimal" defaultValue={centsToInput(w.starter_buffer_target)} onBlur={(e) => { const c = parseDollars(e.target.value); if (c !== null && c >= 0 && c !== w.starter_buffer_target) setStarterTarget(c, income); }} />
        </Field>
        <Field label="Emergency fund (months of essentials)">
          <input className={inputCls} inputMode="numeric" defaultValue={w.emergency_fund_months} onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n > 0 && n <= 24) setW({ emergency_fund_months: n }); }} />
        </Field>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={w.has_education_goal} onChange={(e) => setW({ has_education_goal: e.target.checked })} /> I have an education savings goal</label>
        {w.has_education_goal && <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={!!w.education_goal_met} onChange={(e) => setW({ education_goal_met: e.target.checked })} /> Education goal is fully funded</label>}
        <Field label="Current milestone">
          <Select value={w.stage_override ? String(w.stage_override) : 'auto'} onChange={(v) => setW({ stage_override: v === 'auto' ? undefined : (Number(v) as WealthStage) })} options={STAGE_OPTIONS} />
        </Field>
      </div>
    </Card>
  );
}
