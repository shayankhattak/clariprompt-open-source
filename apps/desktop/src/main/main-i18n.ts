/**
 * The few texts the desktop main process shows itself (a Windows notification, a save dialog title), in the
 * screen language the user chose, or Windows' language. Everything else is translated in the windows.
 */
import { app } from 'electron';
import { resolveUiLanguage, type UiLanguage } from '@clariprompt/shared/languages';
import { getSettings } from './settings';
import { DICTIONARIES } from '@clariprompt/app/i18n/dictionaries';
import { en, type MessageKey } from '@clariprompt/app/i18n/en';
import { transcriptLabels } from '@clariprompt/app/i18n/transcript-labels';

type Key = 'meetingTitle' | 'exportTitle';

const STRINGS: Record<UiLanguage, Record<Key, string>> = {
  en: { meetingTitle: '{app} call detected', exportTitle: 'Save call as Markdown' },
  'en-GB': { meetingTitle: '{app} call detected', exportTitle: 'Save call as Markdown' },
  de: { meetingTitle: '{app}-Anruf erkannt', exportTitle: 'Anruf als Markdown speichern' },
  fr: { meetingTitle: 'Appel {app} détecté', exportTitle: 'Enregistrer l’appel en Markdown' },
  es: { meetingTitle: 'Llamada de {app} detectada', exportTitle: 'Guardar la llamada como Markdown' },
  it: { meetingTitle: 'Chiamata {app} rilevata', exportTitle: 'Salva la chiamata come Markdown' },
  nl: { meetingTitle: '{app}-gesprek gedetecteerd', exportTitle: 'Gesprek opslaan als Markdown' },
  sv: { meetingTitle: '{app}-samtal upptäckt', exportTitle: 'Spara samtalet som Markdown' },
  da: { meetingTitle: '{app}-opkald registreret', exportTitle: 'Gem opkaldet som Markdown' },
  nb: { meetingTitle: '{app}-samtale oppdaget', exportTitle: 'Lagre samtalen som Markdown' },
  fi: { meetingTitle: '{app}-puhelu havaittu', exportTitle: 'Tallenna puhelu Markdown-muodossa' },
  ar: { meetingTitle: 'تم اكتشاف مكالمة {app}', exportTitle: 'حفظ المكالمة بتنسيق Markdown' },
  he: { meetingTitle: 'זוהתה שיחת {app}', exportTitle: 'שמירת השיחה כ-Markdown' },
};

export function mainText(key: Key, vars: Record<string, string> = {}): string {
  return STRINGS[mainLanguage()][key].replace(/\{(\w+)\}/g, (m, name: string) => vars[name] ?? m);
}

/** The screen language the main process should use (the user's choice, or Windows' language). */
export const mainLanguage = (): UiLanguage => resolveUiLanguage(getSettings().uiLanguage, [app.getLocale()]);

/** A text from the app's own dictionaries (tray menu, notifications, the readable transcript). */
export function appText(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const dict = DICTIONARIES[mainLanguage()] as Record<string, string>;
  const text = dict[key] ?? (en as Record<string, string>)[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** The readable transcript's words in the screen language. */
export const mainTranscriptLabels = () => transcriptLabels((k) => appText(k), mainLanguage());
