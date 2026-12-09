import { Icon, useUnsavedChanges } from './ui';
import { useEffect, useRef, useState } from 'react';
import { VOICE_STYLE, compileVoiceStyle, voiceExamples, type VoiceAnswer, type VoiceDraft, type VoiceSessionStatus } from '@clariprompt/shared/voice-style';
import { formatCredits } from '@clariprompt/shared/pricing';
import { DualCapture } from '../capture';
import { cleanError } from '../liveState';
import { Alert } from './ui';
import { useAccount } from './account';
import { t } from '../i18n';
import { isLocal } from '../bridge';

function readQuestion(text: string, onSpeaking: (v: boolean) => void): Promise<void> {
  return new Promise(resolve => {
    if (!window.speechSynthesis) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 0.95;
    const done = () => { clearTimeout(timer); onSpeaking(false); resolve(); };
    const timer = setTimeout(done, 25_000);
    u.onstart = () => onSpeaking(true);
    u.onend = done; u.onerror = done;
    window.speechSynthesis.speak(u);
  });
}

export function VoiceStyleEditor({ value, save }: { value: string; save: (value: string) => Promise<void> }) {
  const account = useAccount();
  const [manual, setManual] = useState(value);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<'intro' | 'interview' | 'review'>('intro');
  const [session, setSession] = useState<VoiceSessionStatus | null>(null);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<VoiceAnswer[]>([]);
  const [answer, setAnswer] = useState('');
  const [draft, setDraft] = useState<VoiceDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [previous, setPrevious] = useState<string | null>(null);
  const capture = useRef<DualCapture | null>(null);
  const sessionRef = useRef('');
  const alive = useRef(true);
  const generation = useRef(0);
  const heard = useRef<Record<string, string>>({});
  const startId = useRef(crypto.randomUUID());
  const deadline = useRef(0);
  const api = window.clariprompt.voiceStyle;
  useUnsavedChanges(manual !== value || (open && phase !== 'intro'));

  useEffect(() => { setManual(value); }, [value]);
  useEffect(() => {
    alive.current = true;
    if (!api) return;
    const offUpdate = api.onUpdate(u => { heard.current[u.id] = u.text; setAnswer(Object.values(heard.current).join(' ').slice(0, VOICE_STYLE.maxAnswerChars)); });
    const offError = api.onError(message => {
      setError(message); void capture.current?.stop(); capture.current = null; setListening(false);
    });
    return () => {
      alive.current = false; generation.current++;
      offUpdate(); offError(); api.cancel();
      void capture.current?.stop(); window.speechSynthesis?.cancel();
      if (sessionRef.current) void api.end(sessionRef.current).catch(() => undefined);
    };
  }, [api]);

  useEffect(() => {
    if (phase !== 'interview' || !session) return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase, session?.sessionRef]);

  useEffect(() => {
    if (phase !== 'interview' || !session?.sessionRef) return;
    const timer = setInterval(() => {
      void api.status(session.sessionRef).then(s => { if (alive.current) setSession(s); }).catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [api, phase, session?.sessionRef]);

  useEffect(() => {
    if (elapsed < VOICE_STYLE.maxSeconds) return;
    void capture.current?.stop(); capture.current = null;
    void api.listenStop().then(text => { if (text && alive.current) setAnswer(text.slice(0, VOICE_STYLE.maxAnswerChars)); });
    window.speechSynthesis?.cancel(); setListening(false);
    setNotice(t('voice.complete'));
  }, [elapsed >= VOICE_STYLE.maxSeconds]);

  async function stopListening() {
    await capture.current?.stop(); capture.current = null;
    const text = await api.listenStop();
    setListening(false); setLevel(0);
    if (text) { setAnswer(text.slice(0, VOICE_STYLE.maxAnswerChars)); return text.slice(0, VOICE_STYLE.maxAnswerChars); }
    return answer;
  }

  async function listen(ref: string) {
    if (Date.now() >= deadline.current) return;
    const gen = generation.current;
    setError(''); window.speechSynthesis?.cancel(); setSpeaking(false);
    heard.current = {}; setAnswer('');
    const cap = new DualCapture(c => { api.sendAudio(c.pcm.buffer as ArrayBuffer); setLevel(c.rms); }, { micOnly: true });
    capture.current = cap;
    try {
      await cap.start();
      if (!alive.current || gen !== generation.current) { await cap.stop(); return; }
      await api.listenStart(ref);
      if (!alive.current || gen !== generation.current) { await cap.stop(); await api.listenStop(); return; }
      setListening(true);
    } catch (e) {
      await cap.stop(); capture.current = null; await api.listenStop();
      if (alive.current) { setError(cleanError(e)); setListening(false); }
    }
  }

  async function ask(text: string, ref: string) {
    const gen = generation.current;
    setQuestion(text); setAnswer(''); heard.current = {};
    await readQuestion(text, v => { if (alive.current) setSpeaking(v); });
    if (alive.current && gen === generation.current) await listen(ref);
  }

  async function start() {
    setBusy(true); setError(''); setNotice('');
    const gen = generation.current;
    try {
      // Ask for microphone permission before opening a billable session.
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.getTracks().forEach(t => t.stop());
      if (!alive.current || gen !== generation.current) return;
      const s = await api.start(startId.current);
      sessionRef.current = s.sessionRef;
      if (!alive.current || gen !== generation.current) { await api.end(s.sessionRef); return; }
      if (s.ended) throw new Error(t('voice.convEnded'));
      setSession(s); setAnswers([]); setElapsed(0); setPhase('interview');
      deadline.current = Date.now() + VOICE_STYLE.maxSeconds * 1000;
      await ask(s.question, s.sessionRef);
    } catch (e) { if (alive.current) setError(cleanError(e)); }
    finally { if (alive.current) setBusy(false); }
  }

  async function advance(finish: boolean) {
    if (!session || busy) return;
    setBusy(true); setError(''); window.speechSynthesis?.cancel(); setSpeaking(false);
    const gen = generation.current;
    try {
      const text = listening || capture.current ? await stopListening() : answer;
      const collected = text.trim() ? [...answers, { question, answer: text.trim() }].slice(0, VOICE_STYLE.maxTurns) : answers;
      if (!collected.length) throw new Error(t('voice.answerOne'));
      if (!finish && !text.trim()) throw new Error(t('voice.answerThis'));
      if (finish || collected.length >= VOICE_STYLE.maxTurns) {
        const result = await api.draft(session.sessionRef, collected);
        if (!alive.current || gen !== generation.current) return;
        setDraft(result); setSession(result.usage); setPhase('review'); setAnswers([]); setAnswer(''); heard.current = {};
        try { setSession(await api.end(session.sessionRef)); } catch { setNotice(t('voice.draftSettling')); }
        void account.refresh();
      } else {
        const result = await api.turn(session.sessionRef, collected);
        if (!alive.current || gen !== generation.current) return;
        setAnswers(collected); setSession(result.usage);
        await ask(result.question, session.sessionRef);
      }
    } catch (e) { if (alive.current && gen === generation.current) setError(cleanError(e)); }
    finally { if (alive.current && gen === generation.current) setBusy(false); }
  }

  async function close() {
    generation.current++; api.cancel(); window.speechSynthesis?.cancel();
    await capture.current?.stop(); capture.current = null;
    if (sessionRef.current) {
      try {
        const s = await api.end(sessionRef.current);
        setNotice(t(s.held ? 'voice.endedSettling' : 'voice.ended', { charged: formatCredits(s.charged) }));
      } catch { setNotice(t('voice.stopped')); }
    }
    sessionRef.current = ''; startId.current = crypto.randomUUID();
    setOpen(false); setPhase('intro'); setSession(null); setDraft(null); setAnswers([]); setAnswer(''); heard.current = {};
    setBusy(false); setListening(false); setSpeaking(false); setError(''); void account.refresh();
  }

  async function persist(text: string) {
    setBusy(true); setError('');
    try {
      await save(text); setPrevious(value); setNotice(t('voice.saved'));
      if (open) { setOpen(false); setPhase('intro'); setDraft(null); sessionRef.current = ''; startId.current = crypto.randomUUID(); }
    } catch (e) { setError(cleanError(e)); }
    finally { setBusy(false); }
  }

  return <div className="voice-style-editor">
    <div className="row wrap" style={{ marginTop: 18 }}>
      <strong className="voice-title"><Icon name="activity" />{t('voice.title')}</strong><span className="spacer" />
      <button className="btn btn-sm" disabled={open || busy || !api} onClick={() => { setOpen(true); setNotice(''); }}>{t('voice.learn')}</button>
    </div>
    <p className="small muted">{t('voice.intro')}</p>
    {!open && <>
      <label className="field"><span className="field-label">{t('voice.yourStyle')}</span><textarea rows={5} maxLength={6000} value={manual} onChange={e => setManual(e.target.value)} placeholder={t('voice.stylePlaceholder')} /></label>
      <div className="row wrap">
        <button className="btn btn-sm" disabled={busy || manual === value} onClick={() => void persist(manual)}>{t('voice.saveWritten')}</button>
        <button className="btn btn-sm btn-ghost" disabled={busy || !value} onClick={async () => { try { await save(''); setPrevious(null); setNotice(t('voice.cleared')); } catch (e) { setError(cleanError(e)); } }}>{t('voice.clear')}</button>
        {previous !== null && <button className="btn btn-sm btn-ghost" disabled={busy} onClick={async () => { try { await save(previous); setPrevious(null); setNotice(t('voice.restored')); } catch (e) { setError(cleanError(e)); } }}>{t('voice.undo')}</button>}
      </div>
    </>}
    {open && <section className={`card voice-session voice-${phase}`} aria-label={t('voice.panelAria')} style={{ marginTop: 14 }}>
      {phase === 'intro' && <>
        <h3>{t('voice.introTitle')}</h3>
        <p>{t('voice.introBody')}</p>
        {isLocal() ? <p>This conversation uses your own provider accounts. Their normal AI and transcription charges apply.</p> : <p><strong>{t('voice.cost', { max: VOICE_STYLE.maxCredits })}</strong> {t('voice.costBody', { max: VOICE_STYLE.maxCredits })}</p>}
        <p className="small muted">{t('voice.privacy')}</p>
        <div className="row wrap"><button className="btn btn-primary" disabled={busy} onClick={() => void start()}>{busy ? t('voice.starting') : isLocal() ? 'Start style conversation' : t('voice.start', { max: VOICE_STYLE.maxCredits })}</button><button className="btn btn-ghost" disabled={busy} onClick={() => void close()}>{t('voice.writeMyself')}</button></div>
      </>}
      {phase === 'interview' && <>
        <div className="row wrap"><strong>{t('voice.questionOf', { n: answers.length + 1, max: VOICE_STYLE.maxTurns })}</strong><span className="spacer" /><span className="small muted">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} / 5:00</span></div>
        {!isLocal() && <p className="small muted">{t('voice.settled', { charged: formatCredits(session?.charged ?? 0), max: VOICE_STYLE.maxCredits })}{session?.held ? t('voice.reserved') : ''}</p>}
        <p className="q-text">{question}</p>
        <p role="status">{speaking ? t('voice.speaking') : listening ? t('voice.listening') : busy ? t('voice.thinking') : t('voice.ready')}{listening ? t('voice.micLevel', { pct: Math.round(Math.min(1, level * 6) * 100) }) : ''}</p>
        <div className="row wrap">
          <button className="btn btn-sm" disabled={busy || elapsed >= VOICE_STYLE.maxSeconds} onClick={async () => { setBusy(true); try { if (listening) await stopListening(); else await listen(session!.sessionRef); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); } }}>{listening ? t('voice.pause') : t('voice.startAnswering')}</button>
          <button className="btn btn-sm btn-ghost" disabled={busy || listening || elapsed >= VOICE_STYLE.maxSeconds} onClick={() => void readQuestion(question, setSpeaking)}>{t('voice.repeat')}</button>
        </div>
        <label className="field" style={{ marginTop: 12 }}><span className="field-label">{t('voice.response')} {listening ? t('voice.responseLive') : t('voice.responseEdit')}</span><textarea rows={4} maxLength={VOICE_STYLE.maxAnswerChars} readOnly={listening || busy} value={answer} onChange={e => setAnswer(e.target.value)} placeholder={t('voice.responsePlaceholder')} /></label>
        <div className="row wrap"><button className="btn btn-primary" disabled={busy || speaking || (!answer.trim() && !listening) || elapsed >= VOICE_STYLE.maxSeconds} onClick={() => void advance(false)}>{answers.length + 1 >= VOICE_STYLE.maxTurns ? t('voice.finishDraft') : t('voice.next')}</button><button className="btn" disabled={busy || (!answers.length && !answer.trim() && !listening)} onClick={() => void advance(true)}>{t('voice.finishEarly')}</button></div>
        {!isLocal() && <p className="tiny muted">{t('voice.creditsNote')}</p>}
      </>}
      {phase === 'review' && draft && <>
        <h3>{t('voice.reviewTitle')}</h3>
        {draft.traits.evidence === 'limited' && <p className="notice">{t('voice.limited')}</p>}
        <label className="field"><span className="field-label">{t('voice.reviewLabel')}</span><textarea rows={7} maxLength={6000} value={draft.style} onChange={e => setDraft({ ...draft, style: e.target.value })} /></label>
        <div className="row wrap">{(['shorter', 'lessFormal', 'simpler'] as const).map(label => <button className="btn btn-sm" key={label} onClick={() => {
          const traits = { ...draft.traits, ...(label === 'shorter' ? { sentenceLength: 'short' as const } : label === 'lessFormal' ? { formality: 'casual' as const } : { vocabulary: 'everyday' as const }) };
          setDraft({ traits, style: compileVoiceStyle(traits), examples: voiceExamples(traits) });
        }}>{t(`voice.${label}`)}</button>)}</div>
        <p className="tiny muted">{t('voice.adjustNote')}</p>
        <h4>{t('voice.examples')}</h4>
        {draft.examples.map((example, i) => <p className="small" key={i}>“{example}”</p>)}
        <p className="tiny muted">{t('voice.examplesNote')}</p>
        <button className="btn btn-primary" disabled={busy || !draft.style.trim()} onClick={() => void persist(draft.style)}>{t('voice.saveStyle')}</button>
      </>}
      {phase !== 'intro' && <div style={{ marginTop: 14 }}><button className="btn btn-sm btn-ghost" onClick={() => void close()}>{t('voice.endNoSave')}</button></div>}
      {session && phase === 'review' && <p className="small muted">{t('voice.used', { charged: formatCredits(session.charged) })}{session.held ? t('voice.pending') : ''}. {t('voice.keepsExisting')} <button className="text-button" onClick={() => void api.status(session.sessionRef).then(setSession).catch(e => setError(cleanError(e)))}>{t('voice.refreshUsage')}</button></p>}
    </section>}
    {error && <Alert>{error}</Alert>}
    {notice && <p role="status" className="small">{notice}</p>}
  </div>;
}
