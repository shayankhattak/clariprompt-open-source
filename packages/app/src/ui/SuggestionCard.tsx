import { useEffect, useState } from 'react';
import { parseSuggestion } from '@clariprompt/shared/suggestion';
import type { Suggestion } from '@clariprompt/shared/types';
import { Alert, Icon, useHotkeys, withKeys } from './ui';
import { t } from '../i18n';

/** "Cues" view (keywords) vs full sentences. Shared by the main window and the overlay via localStorage. */
export function useCueMode(): [boolean, (on: boolean) => void] {
  const read = () => {
    try {
      return localStorage.getItem('view.cues') !== '0';
    } catch {
      return true;
    }
  };
  const [on, setOn] = useState(read);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === 'view.cues' && setOn(read());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const set = (v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem('view.cues', v ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  return [on, set];
}

function Status({ s }: { s: Suggestion }) {
  const hotkeys = useHotkeys();
  if (s.error && !s.text) return null;
  if (s.done && !s.text) return null; // cancelled before it said anything: nothing to wait for
  return (
    <div className="sugg-status">
      {s.status === 'searching' ? (
        <>
          <span className="spinner" style={{ width: 12, height: 12 }} /> {t('sugg.searching')}
        </>
      ) : !s.text ? (
        <>
          <span className="typing"><i /><i /><i /></span> {t('sugg.thinking')}
        </>
      ) : (
        <>
          {s.prepared ? (
            <span className="badge teal" title={withKeys('sugg.preparedTitle', hotkeys.suggest) || undefined}>
              <Icon name="zap" size="sm" /> {t('sugg.prepared')}
            </span>
          ) : (
            <span className="badge brand">
              <Icon name="sparkle" size="sm" /> {t('sugg.suggested')}
            </span>
          )}
          {s.screen && (
            <span className="badge">
              <Icon name="monitor" size="sm" /> {t('sugg.readScreen')}
            </span>
          )}
          {s.searched && (
            <span className="badge teal">
              <Icon name="globe" size="sm" /> {t('sugg.web')}
            </span>
          )}
          {!s.done && <span>{t('sugg.writing')}</span>}
          {s.superseded && <span className="badge" title={t('sugg.cutShortTitle')}>{t('sugg.cutShort')}</span>}
        </>
      )}
    </div>
  );
}

/** `sample`: the scripted sample call, which has nothing to report. */
export function SuggestionCard({ s, compact = false, cues = false, sample = false }: { s: Suggestion; compact?: boolean; cues?: boolean; sample?: boolean }) {
  const [dismissed, setDismissed] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setDismissed(false); setActionError(''); setCopied(false); }, [s.id]);
  const act = async (retry: boolean) => {
    setBusy(true); setActionError('');
    try {
      if (retry) {
        const snapshot = await window.clariprompt.live.snapshot();
        if (!snapshot.running) throw new Error(t('sugg.retryStopped'));
        await window.clariprompt.live.suggestNow();
      } else { const answer = parseSuggestion(s.text); await navigator.clipboard.writeText([answer.say, ...answer.points.map(point => `• ${point}`), answer.note].filter(Boolean).join('\n')); setCopied(true); }
    } catch (error) { setActionError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const p = parseSuggestion(s.text);
  const noReply = /^—?$/.test(p.say) && s.done && !s.superseded && !p.points.length;

  if (compact) {
    return (
      <div className="older">
        <span className="badge">{s.prepared ? t('sugg.badgePrepared') : s.trigger === 'manual' ? t('sugg.badgeAsked') : t('sugg.badgeAuto')}</span>
        <span>{noReply ? <em>{t('sugg.noReply')}</em> : p.say || <em>…</em>}</span>
      </div>
    );
  }

  return (
    <div className="sugg">
      <span className="visually-hidden" role="status" aria-live="polite">{!sample && s.done ? s.error ? t('sugg.failed') : t('sugg.ready') : ''}</span>
      {dismissed ? <button className="text-button" onClick={() => setDismissed(false)}>{t('sugg.restore')}</button> : <>
      <div className="answer-head">
        <Status s={s} />
      </div>
      {s.ask && <div className="sugg-ask">{t('sugg.youAsked', { ask: s.ask.length > 90 ? `${s.ask.slice(0, 90)}…` : s.ask })}</div>}
      {noReply ? (
        <p className="muted">{t('sugg.noReplyLong')}</p>
      ) : s.text ? (
        <>
          {cues && p.cues.length > 0 ? (
            <>
              <ol className="cues">
                {p.cues.map((c, i) => <li key={i}>{c}</li>)}
              </ol>
              {p.say && <div className="say-small">{p.say}</div>}
            </>
          ) : (
            <>
              <div className="say">{p.say}</div>
              {p.points.length > 0 && (
                <ul className="points">
                  {p.points.map((pt, i) => <li key={i}>{pt}</li>)}
                </ul>
              )}
            </>
          )}
          {p.note && (
            <div className="note-warn">
              <Icon name="alert" size="sm" />
              <span>{p.note}</span>
            </div>
          )}
          {p.next.length > 0 && <NextQuestions qs={p.next} />}
        </>
      ) : null}
      {s.error && <div style={{ marginTop: 10 }}><Alert>{s.error}</Alert></div>}
      {s.done && s.text && !sample && (
        <div className="sugg-foot">
          <button type="button" className="text-button" disabled={busy} onClick={() => void act(false)}>{copied ? t('common.copied') : t('common.copy')}</button>
          <button type="button" className="text-button" disabled={busy} onClick={() => void act(true)}>{t('sugg.retry')}</button>
          <button type="button" className="text-button" onClick={() => setDismissed(true)}>{t('sugg.hide')}</button>
          <button type="button" className="text-button" onClick={() => void window.clariprompt.web.open('report')}>{t('about.reportAI')}</button>
        </div>
      )}
      {actionError && <Alert>{actionError}</Alert>}
      </>}
    </div>
  );
}

/**
 * What the answer below responds to. It names the question the answer was written for (never just the newest
 * line), and says so when they have asked something newer since, so an answer is never read under the wrong question.
 */
export function AnswerFor({ s, latest }: { s?: Suggestion | null; latest?: string }) {
  if (s?.ask) return null; // a typed request: the card itself says "You asked …"
  const answering = s?.question;
  if (!answering && !latest) return null;
  const newer = !!answering && !!latest && latest.trim() !== answering.trim() && !!s?.done;
  return (
    <div className="current-question">
      <span className="eyebrow">{answering ? t('workspace.answering') : t('workspace.latestTurn')}</span>
      <p>{answering ?? latest}</p>
      {newer && <p className="tiny current-question-newer" role="status">{t('workspace.newerTurn', { text: latest.length > 90 ? `${latest.slice(0, 90)}…` : latest.replace(/\.+$/, '') })}</p>}
    </div>
  );
}

function NextQuestions({ qs }: { qs: string[] }) {
  return (
    <div className="next-q">
      <div className="eyebrow">{t('sugg.next')}</div>
      {qs.map((q, i) => (
        <div key={i}>↳ {q}</div>
      ))}
    </div>
  );
}
