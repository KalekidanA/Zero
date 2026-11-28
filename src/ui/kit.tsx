import type { ReactNode } from 'react';

export const inputCls = 'w-full rounded border border-gray-300 px-2 py-1.5 text-sm';
export const btn = 'rounded bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-40';
export const btn2 = 'rounded border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-40';
export const btnDanger = 'rounded bg-red-700 px-3 py-1.5 text-sm text-white disabled:opacity-40';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded border border-gray-200 p-3 ${className}`}>{children}</section>;
}

export function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
