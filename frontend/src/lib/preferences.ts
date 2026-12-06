import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type MotionPreference = 'system' | 'reduce' | 'allow';

export interface PreferencesState {
  reduceMotion: MotionPreference;
  shortcutsEnabled: boolean;
  pauseLiveUpdates: boolean;
  setReduceMotion(value: MotionPreference): void;
  setShortcutsEnabled(value: boolean): void;
  setPauseLiveUpdates(value: boolean): void;
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      reduceMotion: 'system',
      shortcutsEnabled: true,
      pauseLiveUpdates: false,
      setReduceMotion: (value) => set({ reduceMotion: value }),
      setShortcutsEnabled: (value) => set({ shortcutsEnabled: value }),
      setPauseLiveUpdates: (value) => set({ pauseLiveUpdates: value }),
    }),
    { name: 'fileflow.preferences' },
  ),
);

export function resolveReducedMotion(preference: MotionPreference): boolean {
  if (preference === 'reduce') return true;
  if (preference === 'allow') return false;
  if (typeof window === 'undefined') return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
