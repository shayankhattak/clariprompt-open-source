import { useEffect, useState, type ReactNode } from 'react';
import type { LiveNotes, Suggestion, TranscriptLineView } from '@clariprompt/shared/types';
import { t, type MessageKey } from '../i18n';
import { NotesPanel } from './NotesPanel';
import { SuggestionCard } from './SuggestionCard';
import { Icon } from './ui';
import { who } from './who';

/** When each part of the scripted call appears, in milliseconds from the start. */
const AT = { line1: 400, line2: 2000, line3: 3800, thinking: 4900, sayFrom: 5600, sayTo: 8000, points: 8300, done: 8800, notes: 9800, end: 12000 };
const STEP_AT = [0, AT.thinking, AT.notes, AT.end];
const STEPS: MessageKey[] = ['sample.step1', 'sample.step2', 'sample.step3', 'sample.step4'];
const TICK = 100;

const reducedMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/**
 * A scripted call played on the real call components (transcript, answer card, notes), so a new customer sees
 * what happens before their first call. Nothing is recorded, sent or charged.
 */
export function SampleCall({ compact = false, loop = false, onFinished, children }: {
  /** Sign-in screen: transcript and answer only. */
  compact?: boolean;
  /** Start again a few seconds after the end. */
  loop?: boolean;
  onFinished?: () => void;
  /** Actions shown under the call (for example "Set up my first profile"). */
  children?: ReactNode;
}) {
  const [ms, setMs] = useState(() => (reducedMotion() ? AT.end : 0));
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(reducedMotion);
  const finished = ms >= AT.end;

  useEffect(() => {
    if (paused || reduced || (finished && !loop)) return;
    const timer = setInterval(() => setMs((m) => (m >= AT.end + 4000 ? 0 : m + TICK)), TICK);
    return () => clearInterval(timer);
  }, [finished, loop, paused, reduced]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => { setReduced(media.matches); if (media.matches) setMs(AT.end); };
    const visibility = () => { if (document.hidden) setPaused(true); };
    media.addEventListener('change', change); document.addEventListener('visibilitychange', visibility);
    return () => { media.removeEventListener('change', change); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  useEffect(() => {
    if (finished) onFinished?.();
  }, [finished]);

  const script: TranscriptLineView[] = [
    { id: 's1', source: 'them', text: t('onboarding.question'), final: true },
    { id: 's2', source: 'me', text: t('onboarding.answer'), final: true },
    { id: 's3', source: 'them', text: t('sample.line3'), final: true },
  ];
  const lines = script.filter((_, i) => ms >= [AT.line1, AT.line2, AT.line3][i]);

  const say = t('sample.say');
  const words = say.split(' ');
  const shown = ms < AT.sayFrom ? 0 : Math.ceil(words.length * Math.min(1, (ms - AT.sayFrom) / (AT.sayTo - AT.sayFrom)));
  const text = shown === 0 ? '' : [
    `SAY: ${words.slice(0, shown).join(' ')}`,
    ms >= AT.points ? `POINTS:\n- ${t('sample.point1')}\n- ${t('sample.point2')}\nNEXT: ${t('sample.next')}` : '',
  ].filter(Boolean).join('\n');
  const suggestion: Suggestion | null = ms < AT.thinking ? null : {
    id: 1, text, status: text ? 'writing' : 'thinking', searched: false, done: ms >= AT.done, trigger: 'auto', firstTokenMs: 800,
  };
  const notes: LiveNotes | null = ms < AT.notes ? null : {
    summary: '', keyPoints: [t('sample.noteKey')], myActions: [t('sample.noteAction')], othersActions: [], openQuestions: [t('sample.noteOpen')], updatedAt: Date.now(),
  };
  const step = STEP_AT.filter((at) => ms >= at).length - 1;
  const playback = !reduced && (loop || !finished) ? <button type="button" className="btn btn-ghost btn-sm" aria-pressed={paused} onClick={() => setPaused(p => !p)}><Icon name={paused ? 'play' : 'pause'} size="sm" />{t(paused ? 'sample.resume' : 'sample.pause')}</button> : null;

  const answer = (
    <div className="card answer-card">
      {suggestion ? <SuggestionCard s={suggestion} sample /> : (
        <div className="answer-empty"><span className="card-icon"><Icon name="sparkle" /></span><span>{t('sample.waiting')}</span></div>
      )}
      {suggestion?.done && <p className="sample-source"><Icon name="folder" size="sm" /> {t('sample.fromProfile')}</p>}
    </div>
  );
  const transcript = (
    <div className={`card ${compact ? 'sample-transcript-compact' : 'transcript-card'}`}>
      <div className="row"><span className="transcript-title">{t('live.transcript')}</span></div>
      <div className="transcript short" aria-hidden={compact}>
        {lines.length === 0 ? <p className="muted" style={{ padding: '8px 0' }}>{t('live.listeningEmpty')}</p> : lines.map((l) => (
          <div key={l.id} className={`line ${l.source}`}>
            <span className="who">{who(l, false)}</span>
            <span className="text">{l.text}</span>
          </div>
        ))}
      </div>
    </div>
  );

  if (compact) {
    return (
      <div className="sample-compact" data-sample-paused={paused || reduced} aria-label={t('onboarding.sample')} role="group">
        <div className="row"><span className="sample-pill"><Icon name="play" size="sm" /> {t('sample.badge')}</span><span className="spacer" />{playback}</div>
        {transcript}
        {answer}
      </div>
    );
  }

  return (
    <section id="sample-call" data-sample-paused={paused || reduced} className="card sample-call" aria-labelledby="sample-title">
      <div className="setup-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="sample-title"><span className="sample-pill"><Icon name="play" size="sm" /> {t('sample.badge')}</span> {t('sample.title')}</h2>
          <p className="small muted">{t('onboarding.sampleNote')}</p>
        </div>
        {playback}
        {finished && <button className="btn btn-ghost btn-sm" onClick={() => { setPaused(false); setMs(reduced ? AT.end : 0); }}><Icon name="refresh" size="sm" /> {t('sample.replay')}</button>}
      </div>
      <ol className="sample-steps">
        {STEPS.map((k, i) => (
          <li key={k} className={i < step || finished ? 'done' : i === step ? 'on' : ''} aria-current={i === step && !finished ? 'step' : undefined}>
            <span className="ss-mark" aria-hidden="true">{i < step || finished ? <Icon name="check" size="sm" /> : i + 1}</span>
            <span>{t(k)}</span>
          </li>
        ))}
      </ol>
      <div className="live-grid sample-grid">
        <div>
          {answer}
          {transcript}
        </div>
        <div className="card notes-col">
          <div className="card-head">
            <span className="card-icon teal"><Icon name="file" /></span>
            <h3>{t('live.notes')}</h3>
          </div>
          {notes ? <NotesPanel notes={notes} /> : <p className="small muted">{t('live.notesSoon')}</p>}
        </div>
      </div>
      {children && <div className="row wrap" style={{ gap: 10, marginTop: 16 }}>{children}</div>}
    </section>
  );
}
