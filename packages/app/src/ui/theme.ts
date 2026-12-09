/**
 * Light or dark screens. A per-device choice kept in localStorage, so every ClariPrompt window (main window,
 * call windows) switches together. Dark stays the default; "Match my computer" follows the system setting live.
 */
export type ThemePref = 'dark' | 'light' | 'system';
const KEY = 'ui.theme';

export function themePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'system' ? v : 'dark';
  } catch {
    return 'dark';
  }
}

const systemLight = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches;

export function applyTheme(pref: ThemePref = themePref()): void {
  if (typeof document === 'undefined') return;
  const light = pref === 'light' || (pref === 'system' && systemLight());
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
}

export function setThemePref(pref: ThemePref): void {
  try { localStorage.setItem(KEY, pref); } catch { /* storage unavailable: this window still switches */ }
  applyTheme(pref);
}

let started = false;
/** Apply now and follow later changes (the system setting, or another window changing the choice). */
export function initTheme(): void {
  applyTheme();
  if (started || typeof window === 'undefined') return;
  started = true;
  if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme());
  window.addEventListener('storage', (e) => { if (e.key === KEY) applyTheme(); });
}
