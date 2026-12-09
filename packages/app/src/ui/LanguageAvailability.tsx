import { t, useUiLanguage } from '../i18n';

/** These newer workflows are not yet translated; declare that before and after entry. */
export function LanguageAvailability() {
  const language = useUiLanguage();
  if (language.startsWith('en')) return null;
  return <p className="notice" role="note" lang={language} dir="auto">{t('locale.professionalEnglish')}</p>;
}
