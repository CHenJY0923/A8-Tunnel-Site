import { useEffect, useSyncExternalStore } from 'react';

const THEME_KEY = 'tunnel-search-theme';
const listeners = new Set<() => void>();
let night: boolean | undefined;

function readNight(fallback: boolean) {
  if (night === undefined) {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'day' || saved === 'night') night = saved === 'night';
    } catch { /* Theme remains available within the active tab. */ }
  }
  return night ?? fallback;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setTunnelNight(value: boolean) {
  if (night === value) return;
  night = value;
  try { localStorage.setItem(THEME_KEY, value ? 'night' : 'day'); } catch { /* Optional persistence. */ }
  for (const listener of listeners) listener();
}

export function useTunnelNight(fallback: boolean) {
  const value = useSyncExternalStore(subscribe, () => readNight(fallback), () => fallback);
  useEffect(() => { if (night === undefined) setTunnelNight(value); }, [value]);
  return value;
}
