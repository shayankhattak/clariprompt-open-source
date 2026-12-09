/**
 * Languages for live calls, translation and written output.
 *
 * CALL_LANGUAGES: every language the speech provider's live model (Nova-3) transcribes, all at the same
 * per-minute price as English (checked against Deepgram's models and languages page on 21 November 2026).
 * Regional variants are listed where they improve recognition (accents, scripts). 'multi' recognizes several
 * languages, also mixed in one call (55 major languages), at the provider's multilingual rate. The server
 * accepts only these codes.
 *
 * TRANSLATE_LANGUAGES: languages a user can read translations, notes and summaries in. The AI model writes
 * them, so the list is the base languages above (without regional variants).
 */

export interface CallLanguageInfo {
  code: string;
  /** What the user sees in the picker. */
  label: string;
  /** The language itself, for translation and written output (no region). */
  base: string;
}

const L = (code: string, label: string, base = label): CallLanguageInfo => ({ code, label, base });

/** English and auto-detect first, then alphabetical. */
export const CALL_LANGUAGES = [
  L('en', 'English (United States)', 'English'),
  L('multi', 'Several languages (auto-detect)', ''),
  L('en-GB', 'English (United Kingdom)', 'English'),
  L('en-IN', 'English (India / South Asia)', 'English'),
  L('en-AU', 'English (Australia)', 'English'),
  L('en-NZ', 'English (New Zealand)', 'English'),
  L('ab', 'Abkhazian'),
  L('ady', 'Adyghe'),
  L('af', 'Afrikaans'),
  L('ak', 'Akan'),
  L('sq', 'Albanian'),
  L('am', 'Amharic'),
  L('ar', 'Arabic'),
  L('hy', 'Armenian'),
  L('as', 'Assamese'),
  L('az', 'Azerbaijani'),
  L('eu', 'Basque'),
  L('be', 'Belarusian'),
  L('bn', 'Bengali'),
  L('brx', 'Bodo'),
  L('bs', 'Bosnian'),
  L('bg', 'Bulgarian'),
  L('ca', 'Catalan'),
  L('ckb', 'Central Kurdish (Sorani)', 'Central Kurdish'),
  L('zh', 'Chinese, Mandarin (Simplified)', 'Chinese (Simplified)'),
  L('zh-TW', 'Chinese, Mandarin (Traditional)', 'Chinese (Traditional)'),
  L('zh-HK', 'Chinese, Cantonese (Traditional)', 'Cantonese'),
  L('hr', 'Croatian'),
  L('cs', 'Czech'),
  L('da', 'Danish'),
  L('dv', 'Divehi'),
  L('nl', 'Dutch'),
  L('nl-BE', 'Dutch (Flemish)', 'Dutch'),
  L('mhr', 'Eastern Mari'),
  L('et', 'Estonian'),
  L('fi', 'Finnish'),
  L('fr', 'French'),
  L('fr-CA', 'French (Canada)', 'French'),
  L('gl', 'Galician'),
  L('ka', 'Georgian'),
  L('de', 'German'),
  L('de-CH', 'German (Switzerland)', 'German'),
  L('el', 'Greek'),
  L('gu', 'Gujarati'),
  L('ha', 'Hausa'),
  L('he', 'Hebrew'),
  L('hi', 'Hindi'),
  L('hu', 'Hungarian'),
  L('is', 'Icelandic'),
  L('id', 'Indonesian'),
  L('it', 'Italian'),
  L('ja', 'Japanese'),
  L('kbd', 'Kabardian'),
  L('kab', 'Kabyle'),
  L('kln', 'Kalenjin'),
  L('kn', 'Kannada'),
  L('ks', 'Kashmiri'),
  L('kk', 'Kazakh'),
  L('rw', 'Kinyarwanda'),
  L('kok', 'Konkani'),
  L('ko', 'Korean'),
  L('ky', 'Kyrgyz'),
  L('lv', 'Latvian'),
  L('lt', 'Lithuanian'),
  L('lg', 'Luganda'),
  L('luo', 'Luo'),
  L('mk', 'Macedonian'),
  L('ms', 'Malay'),
  L('ml', 'Malayalam'),
  L('mr', 'Marathi'),
  L('mn', 'Mongolian'),
  L('ne', 'Nepali'),
  L('kmr', 'Northern Kurdish (Kurmanji)', 'Northern Kurdish'),
  L('no', 'Norwegian'),
  L('ps', 'Pashto'),
  L('fa', 'Persian (Farsi)'),
  L('pl', 'Polish'),
  L('pt-BR', 'Portuguese (Brazil)', 'Portuguese'),
  L('pt-PT', 'Portuguese (Portugal)', 'Portuguese'),
  L('pa', 'Punjabi'),
  L('ro', 'Romanian'),
  L('ru', 'Russian'),
  L('sr', 'Serbian'),
  L('sd', 'Sindhi'),
  L('si', 'Sinhala'),
  L('sk', 'Slovak'),
  L('sl', 'Slovenian'),
  L('es', 'Spanish (Spain)', 'Spanish'),
  L('es-419', 'Spanish (Latin America)', 'Spanish'),
  L('sw', 'Swahili'),
  L('sv', 'Swedish'),
  L('tl', 'Tagalog (Filipino)'),
  L('dav', 'Taita'),
  L('ta', 'Tamil'),
  L('te', 'Telugu'),
  L('th', 'Thai'),
  L('tn', 'Tswana'),
  L('tr', 'Turkish'),
  L('uk', 'Ukrainian'),
  L('ur', 'Urdu'),
  L('ug', 'Uyghur'),
  L('uz', 'Uzbek'),
  L('ve', 'Venda'),
  L('vi', 'Vietnamese'),
  L('cy', 'Welsh'),
  L('yo', 'Yoruba'),
  L('zu', 'Zulu'),
] as const satisfies readonly CallLanguageInfo[];

export type CallLanguage = (typeof CALL_LANGUAGES)[number]['code'];
const CALL_BY_CODE = new Map<string, CallLanguageInfo>(CALL_LANGUAGES.map((l) => [l.code, l]));
export const isCallLanguage = (v: unknown): v is CallLanguage => typeof v === 'string' && CALL_BY_CODE.has(v);
export const callLanguageInfo = (code: string): CallLanguageInfo | undefined => CALL_BY_CODE.get(code);

/** Base languages, alphabetical, plus a few common names people look for. */
export const TRANSLATE_LANGUAGES: readonly string[] = [...new Set(CALL_LANGUAGES.map((l) => l.base).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));
export type TranslateLanguage = string;
export const isTranslateLanguage = (v: unknown): v is TranslateLanguage => typeof v === 'string' && TRANSLATE_LANGUAGES.includes(v);

/** Languages the auto-detect ('multi') mode covers, per the provider (55). Others need their own setting. */
export const MULTI_COVERS = new Set([
  'af', 'ar', 'be', 'bn', 'bs', 'bg', 'ca', 'zh-HK', 'zh', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'nl-BE', 'fr', 'gl', 'de', 'el', 'gu', 'he',
  'hi', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lv', 'lt', 'mk', 'ms', 'mr', 'no', 'fa', 'pl', 'pt', 'ro', 'ru', 'sr', 'sk', 'sl', 'es', 'sv', 'tl',
  'ta', 'te', 'th', 'tr', 'uk', 'vi', 'xh', 'zu',
]);

/** The language name the AI should write in for a call language code ('' for English default or auto-detect). */
export function callLanguageName(code: string | undefined): string {
  if (!code || code === 'multi') return '';
  return callLanguageInfo(code)?.base ?? '';
}

/**
 * Languages the app's own screens are available in, for the markets ClariPrompt sells to: English (US, and UK
 * spelling for the UK, Ireland, Australia and New Zealand), the main Western European and Nordic languages,
 * and Arabic and Hebrew (right to left) for the Middle East.
 */
export const UI_LANGUAGES = [
  { code: 'en', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
  { code: 'it', label: 'Italiano' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'sv', label: 'Svenska' },
  { code: 'da', label: 'Dansk' },
  { code: 'nb', label: 'Norsk bokmål' },
  { code: 'fi', label: 'Suomi' },
  { code: 'ar', label: 'العربية', rtl: true },
  { code: 'he', label: 'עברית', rtl: true },
] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number]['code'];
export const isUiLanguage = (v: unknown): v is UiLanguage => UI_LANGUAGES.some((l) => l.code === v);
export const isRtlLanguage = (code: string): boolean => UI_LANGUAGES.some((l) => l.code === code && 'rtl' in l && l.rtl);

/** English-speaking regions that use British spelling. */
const BRITISH = new Set(['GB', 'UK', 'IE', 'AU', 'NZ', 'ZA', 'IN', 'PK', 'SG', 'HK', 'MT', 'CY', 'AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'EG', 'JO']);

/**
 * A first guess at the call language from the computer's languages, before the user picks one.
 * 'en-AU' → English (Australia); 'en-IE' → English (UK); 'de-AT' → German; nothing usable → English (US).
 */
export function defaultCallLanguage(system: readonly string[]): CallLanguage {
  for (const tag of system) {
    const [lang = '', region = ''] = tag.replace('_', '-').split('-');
    const base = lang.toLowerCase();
    const exact = region ? `${base}-${region.toUpperCase()}` : base;
    if (isCallLanguage(exact)) return exact;
    if (base === 'en') return region.toUpperCase() === 'IE' || region.toUpperCase() === 'UK' ? 'en-GB' : 'en';
    if (isCallLanguage(base)) return base;
  }
  return 'en';
}

/**
 * The screen language: the user's choice, else the first of the computer's languages we have, else English.
 * 'en-AU' → English (UK spelling); 'de-AT' → German; 'no'/'nn' → Norwegian bokmål; 'iw' → Hebrew.
 */
export function resolveUiLanguage(setting: string | undefined, system: readonly string[]): UiLanguage {
  if (setting && isUiLanguage(setting)) return setting;
  for (const tag of system) {
    const [lang = '', region = ''] = tag.replace('_', '-').split('-');
    const base = lang.toLowerCase();
    if (base === 'en') return BRITISH.has(region.toUpperCase()) ? 'en-GB' : 'en';
    if (base === 'no' || base === 'nn') return 'nb';
    if (base === 'iw') return 'he';
    if (isUiLanguage(base)) return base;
  }
  return 'en';
}
