import { WorkspaceArt } from './WorkspaceArt';
import { useEffect, useRef, useState } from 'react';
import { parseFeedback, practiceKindFor, practiceKindsFor, type PracticeFeedback, type PracticeKind } from '@clariprompt/shared/practice';
import type { Profile, Tier } from '@clariprompt/shared/types';
import { formatNumber, t, tn, type MessageKey } from '../i18n';
import { NeedCredits, outOfCredits, useAccount } from './account';
import type { Navigate } from './App';
import { DualCapture } from '../capture';
import { cleanError } from '../liveState';
import { Alert, Empty, Icon, levelPct, PageHead, prefs, Segmented, SwitchRow, TierPicker } from './ui';

type AnswerBy = 'voice' | 'type';
interface Prefs {
  profileId: string;
  tier: Tier;
  n: number;
  kind: PracticeKind;
  answerBy: AnswerBy;
  readAloud: boolean;
}
interface Item {
  question: string;
  answer: string;
  status: 'idle' | 'listening' | 'stopping' | 'grading' | 'graded';
  fb: PracticeFeedback | null;
  error?: string;
}
type Phase = 'setup' | 'loading' | 'running' | 'done';

const DEFAULT_PREFS: Prefs = { profileId: '', tier: 'fast', n: 5, kind: 'mixed', answerBy: 'type', readAloud: true };

/** Mock calls: ClariPrompt plays the other side of the call (an interviewer, a client, a prospect…) from your profile, then scores each reply. */
export function PracticeView({ visible, onNavigate }: { visible: boolean; onNavigate: Navigate }) {
  const account = useAccount();
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [profileError, setProfileError] = useState('');
  const [cfg, setCfg] = useState<Prefs>(() => {
    const saved = { ...DEFAULT_PREFS, ...prefs.json<Prefs>('practice.prefs') };
    return saved.tier === 'fast' || saved.tier === 'pro' ? saved : { ...saved, tier: 'fast' };
  });
  const [jd, setJd] = useState(() => prefs.get('practice.jd'));
  const [phase, setPhase] = useState<Phase>('setup');
  const [items, setItems] = useState<Item[]>([]);
  const [idx, setIdx] = useState(0);
  const [error, setError] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [heard, setHeard] = useState<Record<string, string>>({}); // live transcript of the current answer
  const [level, setLevel] = useState(0);
  const [speechLang, setSpeechLang] = useState('en'); // the practice language, for the read-aloud voice
  const capRef = useRef<DualCapture | null>(null);
  const [needCredits, setNeedCredits] = useState(false);

  const item = items[idx];
  // Who ClariPrompt plays follows the profile's call type; interviews keep their rounds.
  const callType = profiles?.find((p) => p.id === cfg.profileId)?.mode ?? 'interview';
  const interview = callType === 'interview';
  const kind = practiceKindFor(callType, cfg.kind);
  const setPref = (patch: Partial<Prefs>) =>
    setCfg((p) => {
      const next = { ...p, ...patch };
      prefs.set('practice.prefs', JSON.stringify(next));
      return next;
    });
  const patchItem = (i: number, patch: Partial<Item>) => setItems((prev) => prev.map((it, j) => (j === i ? { ...it, ...patch } : it)));

  const loadProfiles = () => {
    setProfileError('');
    return window.clariprompt.profiles.list().then((list) => {
      setProfiles(list);
      setCfg((p) =>
        list.some((x) => x.id === p.profileId) ? p : { ...p, profileId: list[0]?.id ?? '' },
      );
    }).catch((e) => setProfileError(cleanError(e)));
  };
  useEffect(() => {
    void loadProfiles();
    window.clariprompt.settings.get().then((s) => setSpeechLang(s.language === 'multi' ? 'en' : s.language)).catch(() => undefined);
  }, [visible]);

  useEffect(() => {
    const offs = [
      window.clariprompt.practice.onUpdate((u) => setHeard((h) => ({ ...h, [u.id]: u.text }))),
      window.clariprompt.practice.onError((m) => setError(m)),
    ];
    return () => {
      offs.forEach((off) => off());
      void capRef.current?.stop();
      void window.clariprompt.practice.listenStop();
      cancelSpeech();
    };
  }, []);

  useEffect(() => {
    if (!visible) cancelSpeech();
  }, [visible]);

  // Read each new question aloud.
  useEffect(() => {
    if (phase === 'running' && item && cfg.readAloud && visible) speak(item.question, setSpeaking, speechLang);
  }, [phase, idx]);

  async function start(avoid: string[] = []) {
    if (!cfg.profileId) return setError(t('practice.createFirst'));
    if (outOfCredits(account.state)) return setNeedCredits(true);
    setNeedCredits(false);
    setError('');
    setPhase('loading');
    try {
      const qs = await window.clariprompt.practice.questions({
        profileId: cfg.profileId,
        tier: cfg.tier,
        n: cfg.n,
        kind,
        jobDescription: jd,
        avoid,
      });
      setItems(qs.map((question) => ({ question, answer: '', status: 'idle', fb: null })));
      setIdx(0);
      setHeard({});
      setPhase('running');
    } catch (e) {
      setError(cleanError(e));
      setPhase('setup');
    }
  }

  async function grade(i: number, answer: string) {
    if (!answer.trim()) return patchItem(i, { error: t('practice.answerFirst') });
    patchItem(i, { status: 'grading', error: undefined });
    try {
      const raw = await window.clariprompt.practice.feedback({
        profileId: cfg.profileId,
        tier: cfg.tier,
        kind,
        question: items[i].question,
        answer,
        jobDescription: jd,
      });
      patchItem(i, { status: 'graded', fb: parseFeedback(raw) });
      // The feedback opens below the answer: bring it into view so it is not missed.
      requestAnimationFrame(() => document.querySelector('.practice-feedback')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      patchItem(i, { status: 'idle', error: cleanError(e) });
    }
  }

  async function startListening() {
    cancelSpeech(); // never record the question being read out
    setHeard({});
    setError('');
    patchItem(idx, { status: 'listening', error: undefined });
    try {
      await window.clariprompt.practice.listenStart();
      const cap = new DualCapture(
        (c) => {
          window.clariprompt.practice.sendAudio(c.pcm.buffer as ArrayBuffer);
          setLevel(c.rms);
        },
        { micOnly: true },
      );
      await cap.start();
      capRef.current = cap;
    } catch (e) {
      await window.clariprompt.practice.listenStop().catch(() => '');
      patchItem(idx, { status: 'idle', error: cleanError(e) });
    }
  }

  async function stopListening() {
    const i = idx;
    patchItem(i, { status: 'stopping' });
    await capRef.current?.stop();
    capRef.current = null;
    setLevel(0);
    const spoken = await window.clariprompt.practice.listenStop().catch(() => '');
    const answer = [items[i].answer.trim(), spoken].filter(Boolean).join(' ');
    patchItem(i, { status: 'idle', answer });
    setHeard({});
    if (answer) void grade(i, answer);
  }

  function next() {
    cancelSpeech();
    setHeard({});
    if (idx + 1 < items.length) setIdx(idx + 1);
    else finish();
  }

  function finish() {
    setPhase('done');
    void account.refresh();
  }

  async function endPractice() {
    if (capRef.current) await stopListening();
    cancelSpeech();
    finish();
  }

  // ---------- Setup ----------
  if (phase === 'setup' || phase === 'loading') {
    if (profileError) return <div className="page"><PageHead icon="target" title={t('practice.title')} /><Alert>{profileError}</Alert><button className="btn" onClick={() => void loadProfiles()}>{t('common.tryAgain')}</button></div>;
    if (!profiles) return <div className="page"><PageHead icon="target" title={t('practice.title')} /><p role="status">{t('profiles.loading')}</p></div>;
    if (profiles && profiles.length === 0) {
      return (
        <div className="page">
          <PageHead icon="target" title={t('practice.title')} sub={t('practice.emptySub')} />
          <div className="card">
            <Empty icon="user" title={t('practice.emptyTitle')}>
              <p>{t('practice.emptyBody')}</p>
              <button className="btn btn-primary" onClick={() => onNavigate('profiles')}>
                <Icon name="plus" size="sm" /> {t('practice.createProfile')}
              </button>
            </Empty>
          </div>
        </div>
      );
    }
    return (
      <div className="page practice-setup" data-screen="practice">
        <PageHead icon="target" title={t('practice.title')} sub={t('practice.sub')} />
        <div className="live-setup practice-preparation">
          <div className="card stack practice-config">
            <div className="grid-2">
              <label className="field">
                <span className="field-label">{t('live.profile')}</span>
                <select value={cfg.profileId} onChange={(e) => setPref({ profileId: e.target.value })}>
                  {(profiles ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{p.name === t(`mode.${p.mode}.label`) ? p.name : `${p.name} · ${t(`mode.${p.mode}.label`)}`}</option>
                  ))}
                </select>
              </label>
              <div className="field">
                <span className="field-label">{t('practice.questions')}</span>
                <Segmented label={t('practice.questionsAria')} value={cfg.n} onChange={(n) => setPref({ n })} options={[3, 5, 8].map((n) => ({ value: n, label: String(n) }))} />
              </div>
            </div>

            <div className="field">
              <span className="field-label">{interview ? t('practice.type') : t('practice.typeCall')}</span>
              <Segmented
                label={interview ? t('practice.type') : t('practice.typeCall')}
                value={kind}
                onChange={(next: PracticeKind) => setPref({ kind: next })}
                options={practiceKindsFor(callType).map((value) => ({ value, label: t(`practice.kind.${value}`) }))}
              />
            </div>

            <div className="field">
              <span className="field-label">{t('practice.coach')}</span>
              <TierPicker value={cfg.tier} onChange={(tier) => setPref({ tier })} />
            </div>

            <div className="field">
              <span className="field-label">{t('practice.answerBy')}</span>
              <Segmented
                label={t('practice.answerByAria')}
                value={cfg.answerBy}
                onChange={(answerBy) => setPref({ answerBy })}
                options={[
                  { value: 'type', label: <><Icon name="keyboard" size="sm" /> {t('practice.typing')}</> },
                  { value: 'voice', label: <><Icon name="mic" size="sm" /> {t('practice.speaking')}</> },
                ]}
              />
            </div>

            <div className="field">
              <span className="field-label">{interview ? t('practice.jd') : t('practice.brief')}</span>
              <textarea
                aria-label={interview ? t('practice.jdAria') : t('practice.briefAria')}
                rows={5}
                maxLength={8000}
                value={jd}
                placeholder={interview ? t('practice.jdPlaceholder') : t('practice.briefPlaceholder')}
                onChange={(e) => {
                  setJd(e.target.value);
                  prefs.set('practice.jd', e.target.value);
                }}
              />
            </div>

            <div className="row">
              <button className="btn btn-gradient btn-lg" disabled={phase === 'loading' || !cfg.profileId} onClick={() => start()}>
                {phase === 'loading' ? <span className="spinner" /> : <Icon name="play" />}
                {phase === 'loading' ? t('practice.preparing') : t('practice.start')}
              </button>
            </div>
            {needCredits && <NeedCredits state={account.state} />}
            {error && <Alert>{error}</Alert>}
          </div>

          <div className="card">
            <WorkspaceArt kind="practice" />
            <h3>{t('practice.how')}</h3>
            <div className="checklist" style={{ marginTop: 10 }}>
              {(
                [
                  ['target', 'practice.how1.title', 'practice.how1.desc'],
                  ['mic', 'practice.how2.title', 'practice.how2.desc'],
                  ['star', 'practice.how3.title', 'practice.how3.desc'],
                ] as [string, MessageKey, MessageKey][]
              ).map(([icon, titleKey, descKey]) => [icon, t(titleKey), t(descKey)]).map(([icon, title, desc]) => (
                <div key={title} className="check-item" style={{ cursor: 'default' }}>
                  <span className="ci-icon" style={{ background: 'var(--brand-soft)', color: 'var(--brand-hi)' }}>
                    <Icon name={icon as 'target'} size="sm" />
                  </span>
                  <span>
                    <div className="ci-title">{title}</div>
                    <div className="ci-desc">{desc}</div>
                  </span>
                </div>
              ))}
            </div>
            <div className="divider" />
            <SwitchRow
              title={t('practice.readAloud')}
              desc={t('practice.readAloudDesc')}
              checked={cfg.readAloud}
              onChange={(readAloud) => setPref({ readAloud })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ---------- Results ----------
  if (phase === 'done') {
    const scored = items.filter((it) => it.fb?.score != null);
    const avg = scored.length ? scored.reduce((s, it) => s + (it.fb!.score ?? 0), 0) / scored.length : null;
    return (
      <div className="page practice-results" data-screen="practice-results">
        <PageHead icon="target" title={t('practice.resultsTitle')} sub={tn('practice.resultsSub', items.length, { kind: t(`practice.kind.${kind}`) })}>
          <button className="btn" onClick={() => setPhase('setup')}>
            <Icon name="sliders" size="sm" /> {t('practice.changeSettings')}
          </button>
          <button className="btn btn-primary" onClick={() => start(items.map((it) => it.question))}>
            <Icon name="refresh" size="sm" /> {t('practice.newQuestions')}
          </button>
        </PageHead>
        <div className="card">
          <div className="row" style={{ gap: 18, marginBottom: 8 }}>
            {avg != null ? (
              <>
                <span className={`score lg ${scoreClass(avg)}`}>{formatNumber(avg, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
                <span>
                  <h2>{verdictText(avg)}</h2>
                  <div className="muted">{tn('practice.average', scored.length)}</div>
                </span>
              </>
            ) : (
              <span className="muted">{t('practice.noScores')}</span>
            )}
          </div>
          <ol className="results-list">
            {items.map((it, i) => (
              <li key={i}><details className="result-question"><summary>
                <span className={`score sm ${it.fb?.score != null ? scoreClass(it.fb.score) : ''}`}>{it.fb?.score ?? '–'}</span>
                <span>
                  <div>{it.question}</div>
                  {it.fb?.improve[0] && <div className="small muted" style={{ marginTop: 2 }}>{t('practice.fix', { text: it.fb.improve[0] })}</div>}
                </span></summary><div className="result-review"><div className="eyebrow">{t('practice.yourAnswer')}</div><p>{it.answer || t('practice.noScores')}</p>{it.fb && <FeedbackCard fb={it.fb} />}</div></details></li>
            ))}
          </ol>
          {error && <Alert>{error}</Alert>}
        </div>
      </div>
    );
  }

  // ---------- One question ----------
  const listening = item.status === 'listening';
  const busy = item.status === 'stopping' || item.status === 'grading';
  const heardText = Object.values(heard).join(' ');
  return (
    <div className="page practice-session" data-screen="practice-session">
      <div className="controlbar practice-session-bar">
        <strong>{t('practice.questionOf', { n: idx + 1, total: items.length })}</strong>
        <div className="dots">
          {items.map((it, i) => (
            <i key={i} className={`${i === idx ? 'cur' : ''} ${it.fb?.score != null ? scoreClass(it.fb.score) : ''}`} />
          ))}
        </div>
        <span className="badge">{t(`practice.kind.${kind}`)}</span>
        <span className="badge brand">
          <Icon name={cfg.tier === 'pro' ? 'gem' : 'zap'} size="sm" /> {t(`tier.${cfg.tier}.label`)}
        </span>
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost" onClick={endPractice}>{t('practice.end')}</button>
      </div>

      <div className="practice-stage">
      <div className="card answer-card q-card">
        <div className="row">
          <span className="eyebrow">{interview ? t('practice.interviewer') : t('practice.theySay')}</span>
          <span className="spacer" />
          <button className="btn btn-sm btn-ghost" onClick={() => (speaking ? cancelSpeech() : speak(item.question, setSpeaking, speechLang))}>
            <Icon name={speaking ? 'stop' : 'volume'} size="sm" /> {speaking ? t('practice.stopReading') : t('practice.readAloudBtn')}
          </button>
        </div>
        <p className="q-text">{item.question}</p>
      </div>

      <div className="card practice-response" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h3 style={{ flex: 1 }}>{t('practice.yourAnswer')}</h3>
          {cfg.answerBy === 'voice' &&
            (listening ? (
              <>
                <span className="meter">
                  <i style={{ width: `${levelPct(level)}%`, background: 'var(--me)' }} />
                </span>
                <button className="btn btn-sm btn-danger" onClick={stopListening}>
                  <Icon name="stop" size="sm" /> {t('common.done')}
                </button>
              </>
            ) : (
              <button className="btn btn-sm btn-primary" disabled={busy} onClick={startListening}>
                <Icon name="mic" size="sm" /> {item.answer ? t('practice.addMore') : t('practice.startAnswering')}
              </button>
            ))}
        </div>
        {listening ? (
          <p className="heard">{heardText || <span className="muted">{t('practice.listening')}</span>}</p>
        ) : (
          <textarea
            aria-label={t('practice.yourAnswer')}
            rows={kind === 'coding' ? 10 : 6}
            className={kind === 'coding' ? 'code' : ''}
            value={item.answer}
            disabled={busy}
            placeholder={
              kind === 'coding' ? t('practice.phCoding') : cfg.answerBy === 'voice' ? t('practice.phVoice') : t('practice.phType')
            }
            onChange={(e) => patchItem(idx, { answer: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.ctrlKey) {
                e.preventDefault();
                void grade(idx, item.answer);
              }
            }}
          />
        )}
        <div className="row" style={{ marginTop: 14 }}>
          <button className={`btn ${item.fb ? '' : 'btn-primary'}`} disabled={listening || busy || !item.answer.trim()} onClick={() => grade(idx, item.answer)} title={item.fb ? t('practice.againCost') : undefined}>
            {item.status === 'grading' ? <span className="spinner" /> : <Icon name="star" size="sm" />}
            {item.status === 'grading' ? t('practice.reviewing') : item.fb ? t('practice.feedbackAgain') : t('practice.feedback')}
          </button>
          {!item.fb && !listening && <span className="small muted"><span className="kbd">Ctrl</span> <span className="kbd">Enter</span></span>}
          <span className="spacer" />
          <button className={`btn ${item.fb ? 'btn-primary' : 'btn-ghost'}`} disabled={listening || busy} onClick={next}>
            {idx + 1 < items.length ? (item.fb ? t('practice.next') : t('practice.skip')) : t('practice.finish')} <Icon name="arrowRight" size="sm" />
          </button>
        </div>
        {(item.error || error) && <div style={{ marginTop: 12 }}><Alert>{item.error || error}</Alert></div>}
      </div>

      {item.fb && <FeedbackCard fb={item.fb} />}
      </div>
    </div>
  );
}

function FeedbackCard({ fb }: { fb: PracticeFeedback }) {
  return (
    <div className="card practice-feedback" style={{ marginTop: 16 }}>
      <div className="row" style={{ gap: 14 }}>
        {fb.score != null && <span className={`score ${scoreClass(fb.score)}`} aria-label={t('practice.scoreOf', { score: fb.score })}>{fb.score}<small className="score-max">/10</small></span>}
        <div>
          <div className="eyebrow">{t('practice.coachFeedback')}</div>
          <h2 style={{ marginTop: 2 }}>{fb.score != null ? verdictText(fb.score) : t('practice.feedbackTitle')}</h2>
        </div>
      </div>
      {(fb.good.length > 0 || fb.improve.length > 0) && (
        <div className="fb-cols">
          <div className="fb-box good">
            <div className="eyebrow">{t('practice.worked')}</div>
            <ul>{fb.good.map((g, i) => <li key={i}>{g}</li>)}</ul>
          </div>
          <div className="fb-box improve">
            <div className="eyebrow">{t('practice.improve')}</div>
            <ul>{fb.improve.map((g, i) => <li key={i}>{g}</li>)}</ul>
          </div>
        </div>
      )}
      {fb.better && (
        <div className="fb-better">
          <div className="eyebrow">{t('practice.stronger')}</div>
          <RichText text={fb.better} />
        </div>
      )}
    </div>
  );
}

/** Plain text with ``` code blocks. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/```[\w+-]*\n?/);
  return <div>{parts.map((p, i) => (i % 2 ? <pre key={i}>{p.trimEnd()}</pre> : p.trim() && <p key={i}>{p.trim()}</p>))}</div>;
}

const scoreClass = (s: number) => (s >= 8 ? 'good' : s >= 5 ? 'mid' : 'low');
const verdictText = (s: number) =>
  t(s >= 8 ? 'verdict.strong' : s >= 6 ? 'verdict.good' : s >= 4 ? 'verdict.work' : 'verdict.again');

// ---------- Text to speech (Chromium speechSynthesis with the voices built into Windows) ----------
/** A voice for the practice language (a speech code such as 'de' or 'en-GB'), preferring natural voices. */
function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const want = lang.toLowerCase();
  const base = want.split('-')[0];
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(base));
  return voices.find((v) => v.lang.toLowerCase() === want && /natural|online/i.test(v.name)) ?? voices.find((v) => /natural|online/i.test(v.name)) ?? voices.find((v) => v.lang.toLowerCase() === want) ?? voices[0];
}
function speak(text: string, setSpeaking: (b: boolean) => void, lang = 'en'): void {
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.lang = v?.lang ?? (lang === 'en' ? 'en-US' : lang);
    u.rate = 0.95;
    u.onstart = () => setSpeaking(true);
    u.onend = u.onerror = () => setSpeaking(false);
    synth.speak(u);
  } catch {
    setSpeaking(false);
  }
}
function cancelSpeech(): void {
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* not available */
  }
}
