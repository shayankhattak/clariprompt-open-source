/** Browser-only dictionary adapter, selected by the web build. Native dictionaries stay synchronous. */
import type { UiLanguage } from '@clariprompt/shared/languages';
import { en, type Messages } from './en';
const loaded: Partial<Record<UiLanguage, Messages>> = { en };
const pending = new Map<UiLanguage, Promise<void>>();
const loaders: Record<Exclude<UiLanguage, 'en'>, () => Promise<Messages>> = {
  'en-GB': () => import('./locales/en-GB').then(module => module.enGB),
  'de': () => import('./locales/de').then(module => module.de),
  'fr': () => import('./locales/fr').then(module => module.fr),
  'es': () => import('./locales/es').then(module => module.es),
  'it': () => import('./locales/it').then(module => module.it),
  'nl': () => import('./locales/nl').then(module => module.nl),
  'sv': () => import('./locales/sv').then(module => module.sv),
  'da': () => import('./locales/da').then(module => module.da),
  'nb': () => import('./locales/nb').then(module => module.nb),
  'fi': () => import('./locales/fi').then(module => module.fi),
  'ar': () => import('./locales/ar').then(module => module.ar),
  'he': () => import('./locales/he').then(module => module.he),
};
export const DICTIONARIES = new Proxy({} as Record<UiLanguage, Messages>, { get: (_target, language: UiLanguage) => loaded[language] ?? en });
export function loadDictionary(language: UiLanguage): Promise<void> {
  if (loaded[language]) return Promise.resolve();
  const active = pending.get(language);
  if (active) return active;
  const work = loaders[language as Exclude<UiLanguage, 'en'>]().then(messages => { loaded[language] = messages; }).finally(() => { pending.delete(language); });
  pending.set(language, work);
  return work;
}
