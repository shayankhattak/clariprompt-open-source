/**
 * Screen language. `t('key')` returns the text in the current language (falling back to English), `tn()` picks
 * the right plural form, and `useUiLanguage()` re-renders a window's root when the language changes. The choice
 * is shared between ClariPrompt's windows (main window, overlays) through localStorage, so they switch together.
 */
import { useSyncExternalStore } from 'react';
import { CALL_LANGUAGES, isRtlLanguage, isUiLanguage, resolveUiLanguage, type UiLanguage } from '@clariprompt/shared/languages';
import { en, type MessageKey } from './en';
import { DICTIONARIES, loadDictionary } from './dictionaries';

export type { MessageKey } from './en';
export { DICTIONARIES };

type Vars = Record<string, string | number>;
const STORAGE_KEY = 'ui.language'; // the setting ('' = match the computer), mirrored for other windows

let current: UiLanguage = 'en';
const listeners = new Set<() => void>();

const systemLanguages = (): readonly string[] => (typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []);
const readStored = (): string => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
};

function apply(code: UiLanguage): void {
  current = code;
  void loadDictionary(code).then(() => { if (current === code) listeners.forEach(fn => fn()); }).catch(() => { /* English fallback remains usable; a later switch retries loading. */ });
  if (typeof document !== 'undefined') {
    document.documentElement.lang = code;
    document.documentElement.dir = isRtlLanguage(code) ? 'rtl' : 'ltr';
  }
  listeners.forEach((fn) => fn());
}

/** Apply the user's setting ('' = match the computer) and share it with the other windows. */
export function applyUiLanguageSetting(setting: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, setting);
  } catch {
    /* storage unavailable: this window still switches */
  }
  const next = resolveUiLanguage(setting, systemLanguages());
  if (next !== current || typeof document === 'undefined' || document.documentElement.lang !== next) apply(next);
}

/** The language the computer asks for, among those available (for "Match my computer"). */
export const systemUiLanguage = (): UiLanguage => resolveUiLanguage('', systemLanguages());
export const uiLanguage = (): UiLanguage => current;
export const isRtl = (): boolean => isRtlLanguage(current);

/** Re-render when the screen language changes. Call it once in each window's root component. */
export function useUiLanguage(): UiLanguage {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
    () => current,
  );
}

function lookup(key: string): string | undefined {
  const dict = DICTIONARIES[current] as Record<string, string>;
  return dict[key] ?? (en as Record<string, string>)[key]; // en-GB lists only spelling differences
}

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;

/** The text for `key` in the screen language, with {placeholders} filled in. */
export function t(key: MessageKey, vars?: Vars): string {
  return fill(lookup(key) ?? key, vars);
}

/** Keys that have plural forms: 'history.lines' for 'history.lines_one' / 'history.lines_other'. */
export type PluralKey = { [K in MessageKey]: K extends `${infer B}_other` ? B : never }[MessageKey];

/** Plural-aware text: picks _zero/_one/_two/_few/_many/_other by the language's rules; {count} is filled in. */
export function tn(base: PluralKey, count: number, vars?: Vars): string {
  const category = new Intl.PluralRules(current).select(count);
  const dict = DICTIONARIES[current] as Record<string, string>;
  const text = dict[`${base}_${category}`] ?? dict[`${base}_other`] ?? (en as Record<string, string>)[`${base}_${new Intl.PluralRules('en').select(count)}`] ?? (en as Record<string, string>)[`${base}_other`] ?? base;
  return fill(text, { count: formatNumber(count), ...vars });
}

export const formatNumber = (n: number, opts?: Intl.NumberFormatOptions) => new Intl.NumberFormat(current, opts).format(n);
export const formatDate = (ms: number, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(ms).toLocaleDateString(current, opts);
export const formatTime = (ms: number, opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }) => new Date(ms).toLocaleTimeString(current, opts);

/** Codes whose plain form names the language less precisely than our picker label does. */
const DISPLAY_CODE: Record<string, string> = { en: 'en-US', es: 'es-ES', zh: 'zh-Hans', 'zh-TW': 'zh-Hant', 'zh-HK': 'yue' };

/** A language's name in the screen language ("Urdu" → "ourdou" in French); English label when unknown. */
export function languageName(code: string): string {
  const fallback = CALL_LANGUAGES.find((l) => l.code === code)?.label ?? code;
  try {
    const name = new Intl.DisplayNames([current], { type: 'language', fallback: 'none' }).of(DISPLAY_CODE[code] ?? code);
    return name ? name.charAt(0).toLocaleUpperCase(current) + name.slice(1) : fallback;
  } catch {
    return fallback;
  }
}

/** A base language name as stored in settings ("Persian (Farsi)") shown in the screen language. */
export function baseLanguageName(base: string): string {
  const code = CALL_LANGUAGES.find((l) => l.base === base)?.code;
  if (!code) return base;
  const display = code.includes('-') && !['zh-TW', 'zh-HK'].includes(code) ? code.split('-')[0] : code;
  return languageName(display);
}

// Start in the remembered (or the computer's) language before anything renders, so there's no flash of
// English; each window confirms with the saved setting once it loads.
if (typeof window !== 'undefined') {
  const stored = readStored();
  apply(resolveUiLanguage(isUiLanguage(stored) ? stored : '', systemLanguages()));
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) apply(resolveUiLanguage(e.newValue ?? '', systemLanguages()));
  });
}

/** Hosts may wait for the remembered language before first render. */
export async function prepareUiLanguage(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([loadDictionary(current), new Promise<void>(resolve => { timer = setTimeout(resolve, 2500); })]);
  } catch { /* Start with English if the selected chunk is unavailable; later loads still notify subscribers. */ }
  finally { clearTimeout(timer); }
}
