import type { ReactNode } from 'react';

// 16px text: iOS Safari zooms the page when a focused input is smaller than 16px.
export const inputCls = 'box-border w-full min-w-0 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-base focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900';
export const fileCls = 'block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border file:border-gray-300 file:bg-white file:px-3 file:py-2 file:text-sm file:text-gray-900';
export const btn = 'rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-40';
export const btn2 = 'rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-40';
export const btnDanger = 'rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-40';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="mb-1 block text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

/** Input inside <Affix> (the wrapper draws the border). */
export const affixInputCls = 'box-border w-full min-w-0 border-0 bg-transparent px-2.5 py-2 text-base focus:outline-none';

/** Form row: one column under 640px, two from sm up (UPDATE_01 A2). */
export const formGrid = 'grid grid-cols-1 gap-3 sm:grid-cols-2';

/** Input with a $ / % prefix or suffix; the input shrinks instead of overflowing. */
export function Affix({ prefix, suffix, children }: { prefix?: string; suffix?: string; children: ReactNode }) {
  return (
    <div className="flex w-full min-w-0 items-center rounded-md border border-gray-300 bg-white focus-within:border-gray-900 focus-within:ring-1 focus-within:ring-gray-900">
      {prefix && <span className="shrink-0 pl-2.5 text-gray-500">{prefix}</span>}
      <div className="min-w-0 flex-1">{children}</div>
      {suffix && <span className="shrink-0 pr-2.5 text-gray-500">{suffix}</span>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-gray-200 p-4 shadow-sm ${className.includes('bg-') ? '' : 'bg-white'} ${className}`}>{children}</section>;
}

export function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
