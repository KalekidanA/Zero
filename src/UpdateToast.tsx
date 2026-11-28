import { useRegisterSW } from 'virtual:pwa-register/react';

// registerType 'prompt': a new version waits until the user taps Reload, so an update never interrupts a save.
export default function UpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 flex items-center justify-between gap-3 rounded bg-gray-900 p-3 text-sm text-white">
      <span>Update available</span>
      <div className="flex gap-2">
        <button className="rounded bg-white px-3 py-1 text-gray-900" onClick={() => void updateServiceWorker(true)}>Reload</button>
        <button className="px-2 py-1" onClick={() => setNeedRefresh(false)}>Later</button>
      </div>
    </div>
  );
}
