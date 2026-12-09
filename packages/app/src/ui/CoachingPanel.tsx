import { coachingStats, type CoachingLine, type CoachingTip } from '@clariprompt/shared/coaching';
import { formatNumber, t } from '../i18n';

const tipText = (tip: CoachingTip): string => {
  switch (tip.id) {
    case 'longAnswer': return t('coach.tip.longAnswer', { words: tip.words });
    case 'manyFillers': return t('coach.tip.manyFillers', { rate: formatNumber(tip.rate), phrase: tip.phrase });
    default: return t(`coach.tip.${tip.id}`);
  }
};
import { Icon } from './ui';

/** Speaking stats after a call, worked out on this device from the transcript (free, nothing is sent). */
export function CoachingPanel({ lines }: { lines: CoachingLine[] }) {
  const s = coachingStats(lines);
  if (!s) return null;
  const balance = s.talkSharePct >= 70 ? 'warn' : s.talkSharePct <= 20 ? 'warn' : 'ok';
  return (
    <div className="card coaching">
      <div className="card-head">
        <span className="card-icon teal">
          <Icon name="activity" />
        </span>
        <h3 style={{ flex: 1 }}>{t('coach.title')}</h3>
        <span className="tiny muted">{t('coach.free')}</span>
      </div>
      <div className="coach-stats">
        <div className={`coach-stat ${balance}`}>
          <div className="coach-value">{s.talkSharePct}%</div>
          <div className="coach-label">{t('coach.share')}</div>
          <div className="talk-bar" aria-hidden="true">
            <i style={{ width: `${s.talkSharePct}%` }} />
          </div>
        </div>
        <div className="coach-stat">
          <div className="coach-value">{s.avgTurnWords}</div>
          <div className="coach-label">{t('coach.perAnswer', { n: s.longestTurnWords })}</div>
        </div>
        <div className="coach-stat">
          <div className="coach-value">{s.myQuestions}</div>
          <div className="coach-label">{t('coach.questions')}</div>
        </div>
        <div className="coach-stat">
          <div className="coach-value">{s.fillersPer100 === null ? '—' : formatNumber(s.fillersPer100)}</div>
          <div className="coach-label">
            {s.fillersPer100 === null ? t('coach.fillersEnglishOnly') : s.fillers[0] ? t('coach.fillersMostly', { phrase: s.fillers[0].phrase }) : t('coach.fillersRate')}
          </div>
        </div>
      </div>
      {s.tips.length > 0 && (
        <ul className="coach-tips">
          {s.tips.map((tip) => <li key={tip.id}>{tipText(tip)}</li>)}
        </ul>
      )}
      <p className="tiny muted" style={{ marginTop: 8 }}>{t('coach.approx')}</p>
    </div>
  );
}
