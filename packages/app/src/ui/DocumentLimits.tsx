import { formatNumber, t } from '../i18n';
import { MAX_TEXT_NOTE_CHARS, ORGANIZE_MAX_NOTES, ORGANIZE_MAX_REQUEST_BYTES } from '@clariprompt/shared/organization-input';
export function DocumentLimits() {
  return <>{t('profiles.intakeLimits', { chars: formatNumber(MAX_TEXT_NOTE_CHARS), notes: ORGANIZE_MAX_NOTES, mb: ORGANIZE_MAX_REQUEST_BYTES / (1024 * 1024) })}</>;
}
