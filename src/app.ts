import { useStore } from 'zustand';
import { createAppStore, type AppState } from './services/store';

export const app = createAppStore();
export const actions = app.actions;
export function useApp<T>(selector: (s: AppState) => T): T {
  return useStore(app.store, selector);
}
