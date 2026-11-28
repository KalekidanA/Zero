import { useState } from 'react';
import { actions, useApp } from './app';
import { TERMS_VERSION } from './domain/legal';
import UpdateToast from './UpdateToast';
import { BackupBanner } from './ui/Backup';
import { DebtTab } from './ui/DebtTab';
import { Legal, ProfilePicker, Setup, Unlock } from './ui/Gate';
import { MoneyTab } from './ui/MoneyTab';
import { SettingsTab } from './ui/SettingsTab';
import { TodayTab } from './ui/TodayTab';

const TABS = ['Today', 'Debt', 'Money', 'Settings'] as const;
type Tab = (typeof TABS)[number];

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
    <div className="flex min-h-dvh flex-col bg-white text-gray-900">
      {status === 'unlocked' && <Header />}
      {body}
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
      <header className="flex items-center justify-between gap-2 border-b p-3">
        <span className="font-semibold">Zero</span>
        <span className={`text-xs ${saveStatus === 'error' ? 'text-red-700' : 'text-gray-500'}`} role="status" title={saveError ?? undefined}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Not saved — will retry' : 'Saved ✓'}
        </span>
        <div className="relative">
          <button className="rounded border border-gray-300 px-2 py-1 text-sm" onClick={() => setMenu(!menu)} aria-expanded={menu}>{name} ▾</button>
          {menu && (
            <div className="absolute right-0 z-10 mt-1 w-40 rounded border border-gray-200 bg-white shadow">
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
  return (
    <>
      <BackupBanner />
      <main className="mx-auto w-full max-w-2xl flex-1 p-4">
        {tab === 'Today' && <TodayTab />}
        {tab === 'Debt' && <DebtTab />}
        {tab === 'Money' && <MoneyTab />}
        {tab === 'Settings' && <SettingsTab />}
      </main>
      <nav className="sticky bottom-0 grid grid-cols-4 border-t bg-white pb-[env(safe-area-inset-bottom)]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={t === tab ? 'page' : undefined}
            className={`p-3 text-sm ${t === tab ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{t}</button>
        ))}
      </nav>
    </>
  );
}
