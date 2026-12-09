/** Every screen language's texts. No React or browser APIs here, so the desktop main process can use them too. */
import type { UiLanguage } from '@clariprompt/shared/languages';
import { en, type Messages } from './en';
import { enGB } from './locales/en-GB';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { es } from './locales/es';
import { it } from './locales/it';
import { nl } from './locales/nl';
import { sv } from './locales/sv';
import { da } from './locales/da';
import { nb } from './locales/nb';
import { fi } from './locales/fi';
import { ar } from './locales/ar';
import { he } from './locales/he';

export const DICTIONARIES: Record<UiLanguage, Messages> = { en, 'en-GB': enGB, de, fr, es, it, nl, sv, da, nb, fi, ar, he };

/** Native windows/main process already have every dictionary bundled. */
export async function loadDictionary(code: UiLanguage): Promise<void> { void code; }
