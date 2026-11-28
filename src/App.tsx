import { useState } from 'react';
import UpdateToast from './UpdateToast';

const TABS = ['Today', 'Debt', 'Money', 'Settings'] as const;
type Tab = (typeof TABS)[number];

// Phase 0: blank tab shell. Gate 0 (profile, unlock, legal disclaimer) arrives in Phase 2
// and must wrap this before any tab renders.
export default function App() {
  const [tab, setTab] = useState<Tab>('Today');
  return (
    <div className="flex min-h-dvh flex-col bg-white text-gray-900">
      <header className="border-b p-4 font-semibold">Zero</header>
      <main className="flex-1 p-4">
        <h1 className="text-lg font-medium">{tab}</h1>
        <p className="mt-2 text-sm text-gray-500">Nothing here yet.</p>
      </main>
      <nav className="sticky bottom-0 grid grid-cols-4 border-t bg-white pb-[env(safe-area-inset-bottom)]">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-current={t === tab ? 'page' : undefined}
            className={`p-3 text-sm ${t === tab ? 'font-semibold text-gray-900' : 'text-gray-500'}`}
          >
            {t}
          </button>
        ))}
      </nav>
      <UpdateToast />
    </div>
  );
}
