import { t } from '../i18n';

/** "Me", "Them", or "Them 2" when several voices are on the other side, in the screen language. */
export function who(l: { source: 'me' | 'them'; speaker?: number }, multiVoice: boolean): string {
  if (l.source === 'me') return t('common.me');
  return multiVoice && typeof l.speaker === 'number' ? `${t('common.them')} ${l.speaker + 1}` : t('common.them');
}
