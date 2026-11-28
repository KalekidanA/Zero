// Settings → category rules (PLAN.md 7/8): "merchant contains X → category Y", used by CSV import.
import { useState } from 'react';
import { actions, useApp } from '../app';
import { patchRecord, softDelete, upsertRecord } from '../domain/accounts';
import type { CategoryRule } from '../domain/types';
import { btn2, Card, inputCls } from './kit';

const NO_RULES: CategoryRule[] = [];

export function CategoryRules() {
  const rules = useApp((s) => s.data?.rules ?? NO_RULES).filter((r) => !r.deleted_at);
  const [open, setOpen] = useState(false);
  const [contains, setContains] = useState('');
  const [category, setCategory] = useState('');
  const patch = (id: string, p: Partial<CategoryRule>) => actions.update((d) => ({ ...d, rules: patchRecord(d.rules, id, p) }));
  const add = () => {
    if (!contains.trim() || !category.trim()) return;
    const rule: CategoryRule = { id: globalThis.crypto.randomUUID(), updated_at: '', contains: contains.trim().toLowerCase(), category: category.trim() };
    actions.update((d) => ({ ...d, rules: upsertRecord(d.rules, rule) }));
    setContains(''); setCategory('');
  };
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Category rules ({rules.length})</h2>
        <button className="text-sm underline" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Edit'}</button>
      </div>
      <p className="text-xs text-gray-500">CSV import: if the description contains the text, it gets the category. Longer matches win. “Card payment” and “Transfer” rows are recorded as moves between your accounts, not spending.</p>
      {open && (
        <div className="mt-2 space-y-1">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center gap-1">
              <input className={inputCls} defaultValue={r.contains} aria-label="Description contains" onBlur={(e) => e.target.value.trim() && e.target.value !== r.contains && patch(r.id, { contains: e.target.value.trim().toLowerCase() })} />
              <span className="text-gray-400">→</span>
              <input className={inputCls} defaultValue={r.category} aria-label="Category" onBlur={(e) => e.target.value.trim() && e.target.value !== r.category && patch(r.id, { category: e.target.value.trim() })} />
              <label className="flex items-center gap-0.5 text-xs" title="Essential spending"><input type="checkbox" checked={!!r.is_essential} onChange={(e) => patch(r.id, { is_essential: e.target.checked })} />Ess.</label>
              <button className="px-1 text-sm text-red-700" aria-label={`Delete rule ${r.contains}`} onClick={() => actions.update((d) => ({ ...d, rules: softDelete(d.rules, r.id) }))}>✕</button>
            </div>
          ))}
          <div className="flex items-center gap-1 pt-2">
            <input className={inputCls} placeholder="contains…" value={contains} onChange={(e) => setContains(e.target.value)} />
            <span className="text-gray-400">→</span>
            <input className={inputCls} placeholder="category" value={category} onChange={(e) => setCategory(e.target.value)} />
            <button className={btn2} disabled={!contains.trim() || !category.trim()} onClick={add}>Add</button>
          </div>
        </div>
      )}
    </Card>
  );
}
