// Tab 4 (Phase 2 part): profile, storage status, lock / switch, delete profile.
import { useState } from 'react';
import { actions, useApp } from '../app';
import type { Profile } from '../domain/types';
import { btn, btn2, btnDanger, Card, Field, inputCls, Select } from './kit';
import { FILING_STATUSES, INCOME_TYPES, STATEMENT_PERIODS } from './options';

export function SettingsTab() {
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
            <Field label="Statement period"><Select value={profile.statement_period} onChange={(v) => setP({ statement_period: v })} options={STATEMENT_PERIODS} /></Field>
          </div>
        </Card>
      )}
      <Card>
        <h2 className="mb-1 font-medium">Storage</h2>
        <p className="text-sm">
          {persistence === 'persistent' ? 'Storage: persistent ✓'
            : 'Storage may be cleared by the browser — install Zero to your Home Screen and export backups.'}
        </p>
        <p className="mt-1 text-xs text-gray-500">Data is encrypted on this device only. Export / import arrives in a later update.</p>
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
