// .zero export / import UI and the backup nag — PLAN.md 6.
import { useState } from 'react';
import { actions, useApp } from '../app';
import { DecryptError } from '../services/crypto';
import { backupDue, daysSinceBackup, openImportFile, planImport, type CollectionCounts, type ImportMode, type ImportPreview } from '../services/profileTransfer';
import type { VaultData } from '../services/vaultData';
import { btn, btn2, Card, Field, inputCls, fileCls } from './kit';

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function exportAndDownload(transferPassword?: string) {
  const f = await actions.exportBackup(transferPassword);
  downloadText(f.filename, f.text);
  return f.filename;
}

export function BackupBanner() {
  const meta = useApp((s) => s.data?.meta);
  const [msg, setMsg] = useState('');
  if (!meta || !backupDue(meta)) return msg ? <div className="bg-emerald-50 p-2 text-sm">{msg}</div> : null;
  const days = daysSinceBackup(meta);
  return (
    <div className="flex items-center justify-between gap-2 bg-amber-100 p-2 text-sm">
      <span>{meta.last_export_at ? `Last backup was ${days} days ago.` : 'You haven’t exported a backup yet.'} Your data lives only on this device.</span>
      <button className={btn2 + ' shrink-0 bg-white'} onClick={() => void exportAndDownload().then((f) => setMsg(`Saved ${f}. Keep it somewhere safe (e.g. Files / iCloud Drive).`))}>Export now</button>
    </div>
  );
}

export function ExportBackup() {
  const meta = useApp((s) => s.data?.meta);
  const [useTransfer, setUseTransfer] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const problem = useTransfer && (pw.length < 8 ? 'Transfer password must be at least 8 characters.' : pw !== pw2 ? 'Passwords don’t match.' : '');
  const go = async () => {
    setBusy(true); setMsg('');
    try { setMsg(`Saved ${await exportAndDownload(useTransfer ? pw : undefined)}.`); setPw(''); setPw2(''); } catch (e) { setMsg(String(e)); }
    setBusy(false);
  };
  return (
    <div className="space-y-2">
      <p className="text-sm">Download an encrypted <code>.zero</code> file. It opens with {useTransfer ? 'the transfer password below' : 'this profile’s passphrase'}.</p>
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={useTransfer} onChange={(e) => setUseTransfer(e.target.checked)} /> Use a different transfer password</label>
      {useTransfer && (
        <>
          <Field label="Transfer password"><input className={inputCls} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Field label="Confirm transfer password"><input className={inputCls} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        </>
      )}
      {problem && <p className="text-xs text-red-700">{problem}</p>}
      <button className={btn} disabled={busy || !!problem} onClick={() => void go()}>{busy ? 'Encrypting…' : 'Export .zero'}</button>
      {msg && <p className="text-sm">{msg}</p>}
      <p className="text-xs text-gray-500">Last export: {meta?.last_export_at ? new Date(meta.last_export_at).toLocaleString() : 'never'}.</p>
    </div>
  );
}

const countLine = (label: string, c: CollectionCounts, mode: ImportMode) => {
  if (mode === 'replace') return `${label}: ${c.added}`;
  const parts = [`${c.added} new`, `${c.updated} updated`];
  if (c.deleted) parts.push(`${c.deleted} deleted`);
  if (c.keptLocal) parts.push(`${c.keptLocal} kept (newer here)`);
  if (c.duplicates) parts.push(`${c.duplicates} duplicates skipped`);
  if (c.unchanged) parts.push(`${c.unchanged} unchanged`);
  return `${label}: ${parts.join(', ')}`;
};

function PreviewCounts({ p }: { p: ImportPreview }) {
  return (
    <ul className="list-disc pl-5 text-sm">
      {p.mode === 'replace' && <li className="text-red-800">Removes everything on this device for this profile ({p.removed.accounts} accounts, {p.removed.transactions} transactions), then loads:</li>}
      <li>{countLine('Accounts', p.accounts, p.mode)}</li>
      <li>{countLine('Transactions', p.transactions, p.mode)}</li>
      <li>{countLine('Category rules', p.rules, p.mode)}</li>
      <li>{countLine('Budget items', p.budget, p.mode)}</li>
      <li>Profile settings from: {p.profileFrom === 'file' ? 'the file' : 'this device'}</li>
    </ul>
  );
}

/** Pick a .zero file → password → preview → apply. `replaceOnly` for Gate 0 (empty profile). */
export function ImportBackup({ replaceOnly = false, onDone }: { replaceOnly?: boolean; onDone?: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [pw, setPw] = useState('');
  const [incoming, setIncoming] = useState<VaultData | null>(null);
  const [mode, setMode] = useState<ImportMode>(replaceOnly ? 'replace' : 'merge');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const current = useApp((s) => s.data);

  const pick = async (f: File | undefined) => {
    setIncoming(null); setErr(''); setDone('');
    if (!f) return;
    setFileName(f.name);
    setText(await f.text());
  };
  const open = async () => {
    if (!text) return;
    setBusy(true); setErr('');
    try { setIncoming(await openImportFile(text, pw)); } catch (e) {
      setErr(e instanceof DecryptError ? (e.message === 'Not a Zero data file' ? 'That isn’t a Zero backup file.' : 'Wrong password, or the file is damaged.') : String(e instanceof Error ? e.message : e));
    }
    setBusy(false);
  };
  const plan = incoming && current ? planImport(current, incoming, mode) : null;
  const apply = async () => {
    if (!incoming) return;
    actions.update((d) => planImport(d, incoming, mode).data);
    await actions.flush();
    setDone(mode === 'replace' ? 'Backup loaded.' : 'Backup merged.');
    setIncoming(null); setText(null); setPw('');
    onDone?.();
  };

  return (
    <div className="space-y-2">
      <input type="file" className={fileCls} aria-label="Choose a .zero file" onChange={(e) => void pick(e.target.files?.[0])} />
      {text !== null && !incoming && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void open(); }}>
          <Field label={`Password for ${fileName}`} hint="The passphrase of the profile it was exported from, or its transfer password.">
            <input className={inputCls} type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <button className={btn2} disabled={busy || !pw}>{busy ? 'Decrypting…' : 'Open file'}</button>
        </form>
      )}
      {err && <p className="text-sm text-red-700" role="alert">{err}</p>}
      {plan && (
        <div className="space-y-2 rounded border border-gray-200 p-2">
          {!replaceOnly && (
            <div className="flex gap-3 text-sm">
              <label className="flex items-center gap-1"><input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} /> Smart Merge</label>
              <label className="flex items-center gap-1"><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace</label>
            </div>
          )}
          <p className="text-xs text-gray-500">{mode === 'merge' ? 'Keeps the newer copy of each record; deletions carry over; already-imported bank rows are skipped.' : 'This device’s data for this profile is replaced by the file.'}</p>
          <PreviewCounts p={plan.preview} />
          <div className="flex gap-2">
            <button className={btn} onClick={() => void apply()}>{mode === 'merge' ? 'Merge' : 'Replace'}</button>
            <button className={btn2} onClick={() => { setIncoming(null); setText(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {done && <p className="text-sm text-emerald-800">{done}</p>}
    </div>
  );
}

export function BackupCard() {
  return (
    <Card>
      <h2 className="mb-2 font-medium">Backup &amp; move devices</h2>
      <ExportBackup />
      <h3 className="mt-4 mb-1 text-sm font-medium">Import a .zero file</h3>
      <ImportBackup />
    </Card>
  );
}
