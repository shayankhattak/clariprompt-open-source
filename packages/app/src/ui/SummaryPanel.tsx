import { useEffect, useState } from 'react';
import type { AnswerReviewItem, CallSummary, Tier } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import { Alert, Icon } from './ui';
import { WorkflowOutcome } from './WorkflowOutcome';
import { t, tn, type MessageKey } from '../i18n';

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; summary: CallSummary };

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="notes-sec">
      <div className="eyebrow">{title}</div>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

const VERDICT: Record<AnswerReviewItem['verdict'], [MessageKey, string]> = {
  strong: ['review.strong', 'success'],
  ok: ['review.ok', 'warn'],
  weak: ['review.weak', 'danger'],
};

function AnswerReview({ items }: { items?: AnswerReviewItem[] }) {
  if (!items?.length) return null;
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-head">
        <span className="card-icon teal">
          <Icon name="target" />
        </span>
        <div>
          <h3>{t('review.title')}</h3>
          <div className="sub">{t('review.sub')}</div>
        </div>
      </div>
      {items.map((r, i) => (
        <div key={i} className="review-item">
          <div className="review-q">
            <span className={`badge ${VERDICT[r.verdict][1]}`}>{t(VERDICT[r.verdict][0])}</span>
            <span>{r.question}</span>
          </div>
          <div className="review-said">{t('review.said', { text: r.howIAnswered })}</div>
          {r.better && <div className="review-better">{r.better}</div>}
        </div>
      ))}
    </div>
  );
}

/**
 * Call summary with action items, answer review, follow-up email and "add to knowledge base".
 * Live: generated automatically after Stop. History: shows the saved summary, or offers to create one.
 */
export function SummaryPanel({
  profile,
  initial = null,
  load,
  autoLoad = false,
  onGenerated,
  callId,
}: {
  profile: { id: string; name: string } | null; // null = profile deleted / transcript-only call
  initial?: CallSummary | null;
  load: (tier: Tier) => Promise<CallSummary>;
  autoLoad?: boolean;
  onGenerated?: (s: CallSummary) => void;
  callId?: string;
}) {
  const [state, setState] = useState<State>(initial ? { kind: 'ready', summary: initial } : { kind: autoLoad ? 'loading' : 'idle' });
  const [picked, setPicked] = useState<boolean[]>(initial ? initial.brainFacts.map(() => false) : []);
  const [added, setAdded] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');

  const run = (tier: Tier = 'fast') => {
    setState({ kind: 'loading' });
    load(tier)
      .then((summary) => {
        setState({ kind: 'ready', summary });
        setPicked(summary.brainFacts.map(() => false));
        onGenerated?.(summary);
      })
      .catch((e) => setState({ kind: 'error', message: cleanError(e) }));
  };
  useEffect(() => {
    if (autoLoad && !initial) run();
  }, []);

  if (state.kind !== 'ready') {
    return (
      <div className="card">
        <div className="card-head" style={{ marginBottom: state.kind === 'loading' ? 0 : 14 }}>
          <span className="card-icon">
            <Icon name="sparkle" />
          </span>
          <div style={{ flex: 1 }}>
            <h3>{t('summary.title')}</h3>
            <div className="sub">{state.kind === 'loading' ? t('summary.writing') : t('summary.idle')}</div>
          </div>
          {state.kind === 'loading' && <span className="spinner" />}
        </div>
        {state.kind === 'idle' && (
          <button className="btn btn-primary" onClick={() => run()}>
            <Icon name="sparkle" size="sm" /> {t('summary.create')}
          </button>
        )}
        {state.kind === 'error' && (
          <div className="stack-sm">
            <Alert>{state.message}</Alert>
            <div>
              <button className="btn" onClick={() => run()}>
                <Icon name="refresh" size="sm" /> {t('common.tryAgain')}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const s = state.summary;
  const chosen = s.brainFacts.filter((_, i) => picked[i]);

  async function addToBrain() {
    if (!profile || adding) return;
    setAdding(true);
    try {
      const date = new Date().toLocaleDateString('en-GB');
      await window.clariprompt.notes.add(profile.id, `From call "${s.title}" on ${date}:\n${chosen.map((f) => `- ${f}`).join('\n')}`);
      // Learn it straight away. The note already counts in calls if this fails, and Profiles retries on its next visit.
      await window.clariprompt.profiles.organize(profile.id).catch(() => undefined);
      setAdded(tn('summary.added', chosen.length, { name: profile.name }));
    } catch (e) {
      setAddError(cleanError(e));
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <div className="card">
        <div className="summary-head">
          <span className="card-icon">
            <Icon name="sparkle" />
          </span>
          <div style={{ flex: 1 }}>
            <div className="eyebrow">{t('summary.title')}</div>
            <h2 style={{ marginTop: 2 }}>{s.title}</h2>
          </div>
          <button className="btn btn-sm btn-ghost" onClick={() => run('pro')} title={t('summary.redoProTitle')}>
            <Icon name="gem" size="sm" /> {t('summary.redoPro')}
          </button>
        </div>
        <p className="summary-text">{s.summary}</p>
        <div className="grid-2 summary-outcomes">
          <div>
            <List title={t('notes.decisions')} items={s.decisions} />
            <List title={t('notes.keyPoints')} items={s.keyPoints} />
          </div>
          <div>
            <List title={t('notes.myActions')} items={s.myActions} />
            <List title={t('notes.theirActions')} items={s.othersActions} />
          </div>
        </div>
      </div>

      {callId && window.clariprompt.workflow && <WorkflowOutcome key={callId} callId={callId} summary={s} />}
      {s.followUpEmail && !(callId && window.clariprompt.workflow) && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <span className="card-icon">
              <Icon name="send" />
            </span>
            <h3 style={{ flex: 1 }}>{t('summary.email')}</h3>
            <button
              className="btn btn-sm"
              aria-live="polite"
              onClick={async () => {
                setCopyError('');
                try {
                  await navigator.clipboard.writeText(s.followUpEmail);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch (e) { setCopyError(cleanError(e)); }
              }}
            >
              <Icon name={copied ? 'check' : 'copy'} size="sm" />
              {copied ? t('common.copied') : t('common.copy')}
            </button>
          </div>
          <textarea aria-label={t('summary.email')} readOnly rows={Math.min(14, s.followUpEmail.split('\n').length + 1)} value={s.followUpEmail} />
          {copyError && <Alert>{copyError}</Alert>}
        </div>
      )}

      <AnswerReview items={s.answerReview} />

      {s.brainFacts.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <span className="card-icon teal">
              <Icon name="plus" />
            </span>
            <div>
              <h3>{t('summary.factsTitle')}</h3>
              <div className="sub">{t('summary.factsSub')}</div>
            </div>
          </div>
          {s.brainFacts.map((f, i) => (
            <label key={i} className="check">
              <input
                type="checkbox"
                checked={!!picked[i]}
                disabled={!!added || !profile}
                onChange={(e) => setPicked((p) => p.map((v, j) => (j === i ? e.target.checked : v)))}
              />
              <span className="text-2">{f}</span>
            </label>
          ))}
          <div style={{ marginTop: 12 }}>
            {!profile ? (
              <p className="small muted">{t('summary.noProfile')}</p>
            ) : added ? (
              <Alert kind="success">{added}</Alert>
            ) : (
              <button className="btn btn-primary" disabled={!chosen.length || adding} onClick={() => void addToBrain()}>
                {adding && <span className="spinner" />} {chosen.length ? t('summary.addFacts', { count: chosen.length, name: profile.name }) : t('summary.pickFacts')}
              </button>
            )}
            {addError && <div style={{ marginTop: 10 }}><Alert>{addError}</Alert></div>}
          </div>
        </div>
      )}
    </>
  );
}
