import { useEffect, useState } from 'react';
import { actions, useApp } from './app';
import { TERMS_VERSION } from './domain/legal';
import UpdateToast from './UpdateToast';
import { BackupBanner } from './ui/Backup';
import { DebtTab } from './ui/DebtTab';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Legal, ProfilePicker, Setup, Unlock } from './ui/Gate';
import { MoneyTab } from './ui/MoneyTab';
import { SettingsTab } from './ui/SettingsTab';
import { TodayTab } from './ui/TodayTab';

const TABS = ['Today', 'Debt', 'Money', 'Settings'] as const;
export type Tab = (typeof TABS)[number];

export default function App() {
  const status = useApp((s) => s.status);
  const profileId = useApp((s) => s.profileId);
  const consentOk = useApp((s) => s.data?.consent?.terms_version === TERMS_VERSION);
  const hasProfile = useApp((s) => !!s.data?.profile);
  const initError = useApp((s) => s.initError);

  let body;
  if (initError) body = <p className="p-4 text-sm text-red-700">Zero can’t open this browser’s storage ({initError}). Private browsing can block it; try a normal window.</p>;
  else if (status === 'loading') body = <p className="p-4 text-sm text-gray-500">Loading…</p>;
  else if (status === 'locked') body = profileId ? <Unlock /> : <ProfilePicker />;
  else if (!consentOk) body = <Legal />; // must be accepted before any tab renders
  else if (!hasProfile) body = <Setup />;
  else body = <Tabs />;
  return (
    <div className="flex min-h-dvh flex-col bg-gray-50 text-gray-900 antialiased">
      {status === 'unlocked' && <Header />}
      <ErrorBoundary label="this screen">{body}</ErrorBoundary>
      <UpdateToast />
    </div>
  );
}

function Header() {
  const name = useApp((s) => s.profiles.find((p) => p.id === s.profileId)?.display_name ?? '');
  const saveStatus = useApp((s) => s.saveStatus);
  const saveError = useApp((s) => s.saveError);
  const recovered = useApp((s) => s.recoveredFromPrev);
  const [menu, setMenu] = useState(false);
  return (
    <>
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-gray-200 bg-white/95 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <span className="text-lg font-bold tracking-tight">Zero</span>
        <span className={`text-xs ${saveStatus === 'error' ? 'text-red-700' : 'text-gray-500'}`} role="status" title={saveError ?? undefined}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Not saved — will retry' : 'Saved ✓'}
        </span>
        <div className="relative">
          <button className="max-w-[10rem] truncate rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm" onClick={() => setMenu(!menu)} aria-expanded={menu}>{name} ▾</button>
          {menu && <button className="fixed inset-0 z-10 cursor-default" aria-label="Close menu" onClick={() => setMenu(false)} />}
          {menu && (
            <div className="absolute right-0 z-20 mt-1 w-44 rounded-md border border-gray-200 bg-white py-1 shadow-lg">
              <button className="block w-full px-3 py-2 text-left text-sm" onClick={() => { setMenu(false); void actions.selectProfile(null); }}>Switch profile</button>
              <button className="block w-full px-3 py-2 text-left text-sm" onClick={() => { setMenu(false); void actions.lock(); }}>Lock now</button>
            </div>
          )}
        </div>
      </header>
      {recovered && <div className="bg-amber-100 p-2 text-sm">Your latest save couldn’t be read, so Zero opened the previous save. Recent changes may be missing.</div>}
    </>
  );
}

function Tabs() {
  const [tab, setTab] = useState<Tab>('Today');
  const [debtId, setDebtId] = useState<string | undefined>();
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const go = (t: Tab, id?: string) => { setDebtId(id); setTab(t); };
  return (
    <>
      <BackupBanner />
      <main className="mx-auto box-border w-full max-w-screen-sm flex-1 px-4 pt-4 pb-8">
        <ErrorBoundary key={`${tab}:${debtId ?? ''}`} label={`the ${tab} tab`}>
          {tab === 'Today' && <TodayTab onGo={go} />}
          {tab === 'Debt' && <DebtTab initialOpenId={debtId} />}
          {tab === 'Money' && <MoneyTab />}
          {tab === 'Settings' && <SettingsTab focus={debtId} />}
        </ErrorBoundary>
      </main>
      <nav className="sticky bottom-0 z-20 grid grid-cols-4 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        {TABS.map((t) => (
          <button key={t} onClick={() => go(t)} aria-current={t === tab ? 'page' : undefined}
            className={`relative p-3 text-sm ${t === tab ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
            {t === tab && <span className="absolute inset-x-6 top-0 h-0.5 rounded bg-gray-900" />}
            {t}
          </button>
        ))}
      </nav>
    </>
  );
}
