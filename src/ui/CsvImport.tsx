// CSV import — PLAN.md 7: pick account + file → auto-detected (or saved / manual) column mapping →
// preview new / duplicate / skipped → commit. Category edits are remembered as rules.
import { useEffect, useMemo, useState } from 'react';
import { actions, useApp } from '../app';
import { learnRule } from '../domain/categorize';
import type { Account } from '../domain/types';
import { compareDates } from '../lib/date';
import {
  buildImport, categorizedTxn, detectMapping, findMapping, mappingInstitution, parseCsv, saveMapping, userSideValue,
  type ColumnMap, type CsvImportPlan, type ParsedCsv,
} from '../services/csv/csv';
import { dayLabel, money } from './format';
import { btn, btn2, Card, Field, inputCls } from './kit';
import { categoriesOf } from './txnActions';

const NO_RULES: never[] = [];
const PREVIEW_ROWS = 200;

export function CsvImport({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const rules = useApp((s) => s.data?.rules ?? NO_RULES);
  const mappings = useApp((s) => s.data?.csv_mappings ?? NO_RULES);
  const allTxns = useApp((s) => s.data?.transactions ?? NO_RULES);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [csv, setCsv] = useState<ParsedCsv | null>(null);
  const [fileName, setFileName] = useState('');
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [mapSource, setMapSource] = useState<'saved' | 'detected' | 'manual'>('detected');
  const [plan, setPlan] = useState<CsvImportPlan | null>(null);
  const [cats, setCats] = useState<Record<number, string>>({});
  const [err, setErr] = useState('');
  const account = accounts.find((a) => a.id === accountId);
  const categories = useMemo(() => categoriesOf(allTxns), [allTxns]);

  // Pick the mapping when the file or account changes: saved for this institution → auto-detect → manual.
  useEffect(() => {
    if (!csv || !account) return;
    const saved = findMapping(mappings, mappingInstitution(account), csv.headers);
    const detected = saved ?? detectMapping(csv.headers);
    setMap(detected ?? { date_col: '', description_col: '', amount_col: '', charges_positive: false });
    setMapSource(saved ? 'saved' : detected ? 'detected' : 'manual');
  }, [csv, accountId]);

  const mapOk = !!map && !!map.date_col && !!map.description_col && (map.amount_col ? true : !!map.debit_col && !!map.credit_col);
  useEffect(() => {
    let stale = false;
    if (!csv || !account || !map || !mapOk) { setPlan(null); return; }
    void buildImport({ csv, map, account, rules, existing: allTxns }).then((p) => { if (!stale) setPlan(p); });
    return () => { stale = true; };
  }, [csv, account, map, mapOk, rules, allTxns]);

  const pick = async (f: File | undefined) => {
    setErr(''); setPlan(null); setCats({});
    if (!f) return;
    const parsed = parseCsv(await f.text());
    if (parsed.headers.length < 2 || parsed.rows.length === 0) { setErr('That file has no rows (or no header row).'); setCsv(null); return; }
    setFileName(f.name);
    setCsv(parsed);
  };

  const commit = () => {
    if (!plan || !account || !csv || !map) return;
    const fresh = plan.rows.filter((r) => r.status === 'new' && r.txn);
    const txns = fresh.map((r) => (cats[r.line] !== undefined ? categorizedTxn(r.txn!, account, rules, cats[r.line]) : r.txn!));
    actions.update((d) => {
      let nextRules = d.rules;
      for (const r of fresh) if (cats[r.line] !== undefined) nextRules = learnRule(nextRules, r.txn!.merchant, cats[r.line]!);
      return {
        ...d,
        transactions: [...d.transactions, ...txns],
        rules: nextRules,
        csv_mappings: saveMapping(d.csv_mappings, mappingInstitution(account), csv.headers, map),
      };
    });
    onClose();
  };

  const col = (label: string, key: 'date_col' | 'description_col' | 'amount_col' | 'debit_col' | 'credit_col') => (
    <Field label={label}>
      <select className={inputCls} value={map?.[key] ?? ''} onChange={(e) => { setMap({ ...map!, [key]: e.target.value }); setMapSource('manual'); }}>
        <option value="">—</option>
        {csv!.headers.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </Field>
  );
  const split = !!map && map.amount_col === undefined;
  const fresh = plan?.rows.filter((r) => r.status === 'new') ?? [];
  const beforeSnapshot = account ? fresh.filter((r) => compareDates(r.txn!.date, account.snapshot_date) <= 0).length : 0;

  return (
    <Card>
      <h2 className="mb-3 font-medium">Import CSV</h2>
      <div className="space-y-3">
        <Field label="Into account">
          <select className={inputCls} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.institution ? ` (${a.institution})` : ''}</option>)}
          </select>
        </Field>
        <Field label="Bank or card export (.csv)">
          <input type="file" accept=".csv,text/csv" className="block w-full text-sm" onChange={(e) => void pick(e.target.files?.[0])} />
        </Field>
        {err && <p className="text-sm text-red-700">{err}</p>}
        {csv && map && (
          <div className="space-y-2 rounded border border-gray-200 p-2">
            <p className="text-xs text-gray-600">
              {fileName}: {csv.rows.length} rows. Columns {mapSource === 'saved' ? `from your saved ${mappingInstitution(account!)} mapping` : mapSource === 'detected' ? 'detected automatically' : 'set manually'} — check them.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {col('Date', 'date_col')}
              {col('Description', 'description_col')}
            </div>
            <div className="flex gap-3 text-sm">
              <label className="flex items-center gap-1"><input type="radio" checked={!split} onChange={() => setMap({ ...map, amount_col: map.amount_col ?? '', debit_col: undefined, credit_col: undefined })} /> One amount column</label>
              <label className="flex items-center gap-1"><input type="radio" checked={split} onChange={() => setMap({ ...map, amount_col: undefined, debit_col: map.debit_col ?? '', credit_col: map.credit_col ?? '' })} /> Debit + credit columns</label>
            </div>
            {split ? <div className="grid grid-cols-2 gap-2">{col('Debit (money out)', 'debit_col')}{col('Credit (money in)', 'credit_col')}</div> : col('Amount', 'amount_col')}
            {!split && (
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={map.charges_positive} onChange={(e) => setMap({ ...map, charges_positive: e.target.checked })} /> Charges are positive in this file</label>
            )}
            {!mapOk && <p className="text-xs text-red-700">Choose the date, description and amount columns.</p>}
          </div>
        )}
        {plan && account && (
          <>
            <p className="text-sm"><strong>{plan.counts.new} new</strong> · {plan.counts.duplicate} duplicate (already imported) · {plan.counts.skipped} skipped</p>
            {beforeSnapshot > 0 && <p className="text-xs text-amber-800">{beforeSnapshot} new rows are dated on/before this account’s balance date ({dayLabel(account.snapshot_date)}); they’re recorded but don’t change its balance.</p>}
            {plan.rows.some((r) => r.status === 'skipped') && (
              <details className="text-xs text-gray-600"><summary>Skipped rows</summary>
                {plan.rows.filter((r) => r.status === 'skipped').map((r) => <div key={r.line}>Line {r.line}: {r.reason}</div>)}
              </details>
            )}
            <datalist id="csv-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            <ul className="divide-y text-sm">
              {fresh.slice(0, PREVIEW_ROWS).map((r) => {
                const t = cats[r.line] !== undefined ? categorizedTxn(r.txn!, account, rules, cats[r.line]) : r.txn!;
                const v = userSideValue(t, account);
                return (
                  <li key={r.line} className="flex items-center gap-2 py-1">
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{t.merchant || '(no description)'}</div>
                      <div className="text-xs text-gray-500">{dayLabel(t.date)} · {t.type === 'adjustment' ? 'transfer (not income/spending)' : t.type.replace('_', ' ')}</div>
                    </div>
                    <input className={`${inputCls} w-32`} list="csv-cats" value={t.category} aria-label={`Category for line ${r.line}`} onChange={(e) => setCats({ ...cats, [r.line]: e.target.value })} />
                    <span className={`w-24 text-right tabular-nums ${v < 0 ? '' : 'text-emerald-700'}`}>{v > 0 ? '+' : ''}{money(v)}</span>
                  </li>
                );
              })}
            </ul>
            {fresh.length > PREVIEW_ROWS && <p className="text-xs text-gray-500">Showing the first {PREVIEW_ROWS} of {fresh.length} new rows.</p>}
          </>
        )}
        <div className="flex gap-2">
          <button className={btn} disabled={!plan || plan.counts.new === 0} onClick={commit}>Import {plan?.counts.new ?? 0} rows</button>
          <button className={btn2} onClick={onClose}>Cancel</button>
        </div>
        <p className="text-xs text-gray-500">Changing a category remembers it as a rule for next time. Rules live in Settings.</p>
      </div>
    </Card>
  );
}
