import { KnowledgeEditor } from './KnowledgeEditor';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { IntakeSource, ExclusionsFile, OMISSION, defaultUsePolicy, eligibleSources, isReview, questionKey, selectIntakeContext, splitIntakeText, type IntakeAction, type IntakeBundle, type IntakeSession, type UsePolicy } from '@clariprompt/shared/intake';
import type { LibraryItem, Profile } from '@clariprompt/shared/types';
import { MODES, isMode } from '@clariprompt/shared/modes';
import type { WorkflowState } from '@clariprompt/shared/workflow';
import { DualCapture } from '../capture';
import { cleanError, isCreditError } from '../liveState';
import { NeedCredits, outOfCredits, useAccount } from './account';
import { formatDate, t, type MessageKey } from '../i18n';
import { GUIDE } from '@clariprompt/shared/guide';
import { IntakeSourceCard } from './IntakeSourceCard';
import { Alert, Icon, prefs, useUnsavedChanges, askConfirm } from './ui';

const OMISSION_TEXT: Record<string, MessageKey> = {
  [OMISSION.restore]: 'intake.reasonRestore',
  [OMISSION.document]: 'intake.reasonDocument',
  [OMISSION.budget]: 'intake.reasonBudget',
  [OMISSION.outdated]: 'intake.reasonOutdated',
  [OMISSION.covered]: 'intake.reasonCovered',
  [OMISSION.partial]: 'intake.reasonPartial',
};
const omissionReason = (reason: string) => t(OMISSION_TEXT[reason] ?? 'intake.reasonPolicy');

/** Intake errors come from shared English text; show them in the user's language. Unknown errors pass through. */
const ERROR_TEXT: [RegExp, MessageKey][] = [
  [/already running/i, 'intake.errBusy'],
  [/original source is private, removed or awaiting review/i, 'intake.errReviewSource'],
  [/allowed to use AI first/i, 'intake.errNoAiSources'],
  [/optional improvement session/i, 'intake.errImprove'],
  [/Enter an answer/i, 'intake.errAnswer'],
  [/restored (memory|sources|information)/i, 'intake.errRestore'],
  [/no longer exists|no longer active|not found|missing evidence|detached|unavailable/i, 'intake.errMissing'],
  [/changed/i, 'intake.errChanged'],
  [/source limit|operation limit|28 MB|storage limit|source-and-version/i, 'intake.errLimit'],
  [/too long|is empty|invalid|^\s*\[/i, 'intake.errInvalid'],
];
export function intakeError(error: unknown): string {
  const message = cleanError(error);
  const match = ERROR_TEXT.find(([pattern]) => pattern.test(message));
  return match ? t(match[1]) : message;
}

/** A title cut at a word, with an ellipsis, so it never ends mid-word ("…delegatin"). */
const shortTitle = (text: string, max = 80) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trimEnd()}…`;
};

const download = (name: string, value: unknown) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export function ProfileIntakeView({ profile, focusOnMount = false, onSaved, onUseInCall, onDeleted, onDuplicated }: {
  profile: Profile; focusOnMount?: boolean; onSaved: () => void; onUseInCall: () => void; onDeleted: () => void; onDuplicated: (p: Profile) => void;
}) {
  const api = window.clariprompt.intake!;
  const account = useAccount();
  const [needCredits, setNeedCredits] = useState(false);
  // A new profile walks through the quick questions one after another until three are asked or the user leaves the run.
  const [guiding, setGuiding] = useState(false);
  const guidingRef = useRef(false);
  const setGuidingBoth = (on: boolean) => { guidingRef.current = on; setGuiding(on); };
  const [bundle, setBundle] = useState<IntakeBundle | null>(null), [draft, setDraft] = useState(''), [answer, setAnswer] = useState('');
  const [name, setName] = useState(profile.name), [policy, setPolicy] = useState<UsePolicy>(defaultUsePolicy);
  const [busy, setBusy] = useState(false), [organizing, setOrganizing] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [saved, setSaved] = useState('');
  const [search, setSearch] = useState(''), [review, setReview] = useState('');
  const [visibleSources, setVisibleSources] = useState(5), [legacyDraft, setLegacyDraft] = useState('');
  const [conflict, setConflict] = useState<IntakeBundle | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false), [memoryOpen, setMemoryOpen] = useState(false);
  const [demo, setDemo] = useState(false), [restoreIds, setRestoreIds] = useState<string[]>([]);
  const deferredSearch = useDeferredValue(search);
  const sources = useMemo(() => (bundle?.sources ?? []).filter(v => v.active && `${v.title} ${v.kind === 'text' ? v.content : ''}`.toLocaleLowerCase().includes(deferredSearch.toLocaleLowerCase())), [bundle?.sources, deferredSearch]);
  const [library, setLibrary] = useState<LibraryItem[]>([]), [workflow, setWorkflow] = useState<WorkflowState | null>(null);
  const [selectedLibrary, setSelectedLibrary] = useState(''), [selectedWork, setSelectedWork] = useState('');
  const [voice, setVoice] = useState(''), [recording, setRecording] = useState(false), [storage, setStorage] = useState<boolean | null>(null);
  const [voiceStopping, setVoiceStopping] = useState(false);
  const current = useRef<IntakeBundle | null>(null), draftRef = useRef(''), saveChain = useRef<Promise<void>>(Promise.resolve()), alive = useRef(true);
  const answerRef = useRef(''), reviewRef = useRef(''), busyRef = useRef(false), stoppingVoice = useRef(false), focusArmed = useRef(false);
  const questionInput = useRef<HTMLTextAreaElement>(null), resultHeading = useRef<HTMLHeadingElement>(null);
  const capture = useRef<DualCapture | null>(null), voiceLines = useRef(new Map<string, string>()), heading = useRef<HTMLHeadingElement>(null);

  const update = useCallback((b: IntakeBundle) => {
    const previous = current.current, previousReview = previous?.session.reviewDraft ?? previous?.session.organized ?? '';
    // Adopt saved review text only while the user has not edited it here.
    if (!previous || reviewRef.current === previousReview) { reviewRef.current = b.session.reviewDraft ?? b.session.organized; if (alive.current) setReview(reviewRef.current); }
    current.current = b;
    if (alive.current) { setBundle(b); setPolicy(b.session.capturePolicy); }
  }, []);
  /** Session-only writes (autosave) skip reloading every source. */
  const actSession = useCallback(async (action: IntakeAction): Promise<IntakeSession> => api.actSession ? api.actSession(profile.id, action) : (await api.act(profile.id, action)).session, [api, profile.id]);
  const chain = useCallback((save: () => Promise<void>) => { const next = saveChain.current.catch(() => undefined).then(save); saveChain.current = next; return next; }, []);
  const flush = useCallback(() => chain(async () => {
    const b = current.current, text = draftRef.current;
    if (!alive.current || !b || demo || text === b.session.draft) return;
    setSaved(t('intake.saving'));
    const session = await api.saveDraft(profile.id, text, b.session.draftRevision);
    current.current = { ...current.current!, session };
    if (alive.current) { setBundle(current.current); setSaved(t('intake.saved')); }
  }), [api, chain, profile.id, demo]);
  const flushAnswer = useCallback(() => chain(async () => {
    const b = current.current, q = b?.session.questions.find(v => v.key === b.session.activeQuestion);
    if (!alive.current || !b || !q || q.answer === answerRef.current || b.session.finished) return;
    const session = await actSession({ type: 'question-draft', key: q.key, sessionId: b.session.sessionId, text: answerRef.current, expectedRevision: q.answerRevision });
    update({ ...current.current!, session });
  }), [actSession, chain, update]);
  const flushReview = useCallback(() => chain(async () => {
    const b = current.current, text = reviewRef.current;
    if (!alive.current || !b || text === (b.session.reviewDraft ?? b.session.organized)) return;
    const session = await actSession({ type: 'review-draft', text, expectedRevision: b.session.reviewRevision });
    update({ ...current.current!, session });
  }), [actSession, chain, update]);

  useEffect(() => { const q = current.current?.session.questions.find(v => v.key === current.current?.session.activeQuestion); answerRef.current = q?.answer ?? ''; setAnswer(answerRef.current); }, [bundle?.session.activeQuestion]);
  useEffect(() => { const timer = setTimeout(() => void flushReview().catch(e => { if (alive.current) setError(intakeError(e)); }), 600); return () => clearTimeout(timer); }, [review, flushReview]);
  useEffect(() => { if (!bundle?.session.activeQuestion) return; const timer = setTimeout(() => void flushAnswer().catch(e => { if (alive.current) setError(intakeError(e)); }), 600); return () => clearTimeout(timer); }, [answer, bundle?.session.activeQuestion, flushAnswer]);
  // Move focus only for changes made after the profile opened, never merely because it was opened.
  useEffect(() => {
    if (!bundle) return;
    if (!focusArmed.current) { focusArmed.current = true; return; }
    if (bundle.session.activeQuestion) questionInput.current?.focus(); else if (bundle.session.finished) resultHeading.current?.focus();
  }, [bundle?.session.activeQuestion, bundle?.session.finished]);
  useUnsavedChanges(name !== profile.name || (review !== (bundle?.session.reviewDraft ?? bundle?.session.organized ?? '')) || (!!bundle && draft !== bundle.session.draft) || (!!bundle?.session.activeQuestion && answer !== (bundle.session.questions.find(q => q.key === bundle.session.activeQuestion)?.answer ?? '')) || voice.trim() !== '');

  useEffect(() => {
    alive.current = true;
    void api.read(profile.id).then(b => {
      if (!alive.current) return;
      // A brand-new, empty profile starts with the quick questions (local and free) instead of a blank form.
      const fresh = focusOnMount && !b.session.finished && b.sources.length === 0 && !b.session.draft && !b.session.activeQuestion && b.session.asked.length === 0;
      if (fresh) setGuidingBoth(true);
      update(b); draftRef.current = b.session.draft; setDraft(b.session.draft);
      if (fresh) void run(claim, false);
      else if (focusOnMount && !b.session.finished) heading.current?.focus();
    }).catch(e => { if (alive.current) setError(intakeError(e)); });
    void Promise.all([window.clariprompt.library.list(), window.clariprompt.workflow?.get()]).then(([items, w]) => { if (alive.current) { setLibrary(items); setWorkflow(w ?? null); } }).catch(() => undefined);
    void navigator.storage?.persisted?.().then(v => { if (alive.current) setStorage(v); }).catch(() => undefined);
    const old = prefs.json<{ answers: Record<string, string> }>(`guide.${profile.id}`);
    if (old.answers) setLegacyDraft(Object.values(old.answers).filter(v => typeof v === 'string' && v.trim()).join('\n\n'));
    const offError = window.clariprompt.practice.onError(message => {
      void capture.current?.stop(); capture.current = null; void window.clariprompt.practice.listenStop().catch(() => undefined);
      if (alive.current) { setRecording(false); setError(message); }
    });
    const stop = window.clariprompt.practice.onUpdate(u => { voiceLines.current.set(u.id, u.text); if (alive.current) setVoice([...voiceLines.current.values()].join(' ')); });
    return () => {
      alive.current = false; stop(); offError(); void capture.current?.stop();
      if (capture.current) void window.clariprompt.practice.listenStop().catch(() => undefined);
      capture.current = null;
    };
  }, [api, profile.id, update]);
  useEffect(() => {
    if (!bundle || demo || draft === bundle.session.draft) return;
    const timer = setTimeout(() => void flush().catch(e => { if (alive.current) { setError(intakeError(e)); setSaved(t('intake.unsaved')); } }), 600);
    return () => clearTimeout(timer);
  }, [draft, bundle, demo, flush]);

  // Collapsible sections follow the flow (open while capturing, collapsed when finished) but keep the user's own toggles.
  const firstQuestions = guiding && !!bundle && !bundle.session.finished;
  const forceCapture = !!bundle && !firstQuestions && (!bundle.session.finished || !!draft || recording || demo);
  const forceMemory = !!bundle && !!search;
  useEffect(() => { setCaptureOpen(forceCapture); }, [forceCapture]);
  useEffect(() => { setMemoryOpen(forceMemory); }, [forceMemory]);

  async function run(fn: () => Promise<void>, saveFirst = true) {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try { if (saveFirst) { await flush(); await flushAnswer(); await flushReview(); } await fn(); return true; }
    catch (e) { if (alive.current) setError(intakeError(e)); return false; }
    finally { busyRef.current = false; if (alive.current) setBusy(false); }
  }
  async function act(a: IntakeAction) { const b = await api.act(profile.id, a); update(b); onSaved(); return b; }
  async function add(text: string, title?: string, origin: IntakeSource['origin'] = 'typed', consumeDraft = false, referenceId?: string) {
    const now = Date.now(), id = crypto.randomUUID();
    if (demo && consumeDraft) throw Error(t('intake.demoHint'));
    const sources = (referenceId ? [text] : splitIntakeText(text)).map((content, index) => IntakeSource.parse({ id: `${id}:${index}`, profileId: profile.id, kind: 'text', title: shortTitle(title || text.split('\n')[0] || t('intake.notesTitle')), content, sectionIndex: index, policy, revision: 1, createdAt: now, updatedAt: now, origin, referenceId }));
    await act({ type: 'capture', operationId: id, sources, ...(consumeDraft ? { clearDraftRevision: current.current!.session.draftRevision } : {}) });
    if (consumeDraft) { draftRef.current = ''; setDraft(''); }
    setSaved(t('intake.saved'));
  }
  async function claim() {
    let b = current.current!;
    if (b.session.finished) b = await act({ type: 'improve', sessionId: crypto.randomUUID() });
    const candidates = b.session.gaps.length
      ? b.session.gaps.map(prompt => ({ key: questionKey(prompt), prompt }))
      : GUIDE[profile.mode].slice(0, 3).map(step => ({ key: questionKey(step.slot), prompt: t(`guide.${profile.mode}.${step.slot}.q` as MessageKey) }));
    const next = candidates.find(c => !b.session.questions.some(q => q.key === c.key && q.disposition !== 'open') && !b.session.asked.includes(c.key));
    if (next) await act({ type: 'claim', ...next });
    else await act({ type: 'finish' });
  }

  async function respond(disposition: 'answered' | 'unknown' | 'irrelevant' | 'later') {
    const key = current.current?.session.activeQuestion; if (!key) return;
    await act({ type: 'respond', key, disposition, answer: answerRef.current, policy }); answerRef.current = ''; setAnswer('');
    const after = current.current?.session;
    if (guidingRef.current && after && !after.finished && after.asked.length < 3) await claim();
    else setGuidingBoth(false);
  }
  /** Saves the draft and any typed answer, then finishes. While organizing, it only finishes: a new source would discard the paid result. */
  async function finish(thenUseInCall = false) {
    if (organizing) {
      const b = await api.act(profile.id, { type: 'finish' }); update(b); onSaved();
      setNotice(t('intake.finishWhileOrganizing'));
      return;
    }
    await run(async () => {
      if (draftRef.current.trim()) await add(draftRef.current, undefined, 'typed', true);
      if (current.current!.session.activeQuestion && answerRef.current.trim()) await respond('answered');
      await act({ type: 'finish' });
      if (thenUseInCall) onUseInCall();
      else setNotice(selectIntakeContext(current.current!).text ? t('intake.doneHint') : t('intake.empty'));
    });
  }
  async function organizeNow() {
    if (busyRef.current) return;
    if (outOfCredits(account.state)) { setNeedCredits(true); return; }
    setNeedCredits(false);
    setOrganizing(true);
    try { await run(async () => { update(await api.organize(profile.id)); }); }
    finally { if (alive.current) setOrganizing(false); }
  }
  useEffect(() => { if (!recording) return; const timeout = setTimeout(() => { void stopVoice().catch(e => { if (alive.current) setError(intakeError(e)); }); }, 300_000); return () => clearTimeout(timeout); }, [recording]);
  async function stopVoice() {
    if (stoppingVoice.current) return;
    stoppingVoice.current = true;
    if (alive.current) setVoiceStopping(true);
    const cap = capture.current; capture.current = null;
    try {
      const stopCapture = cap?.stop();
      if (alive.current) setRecording(false);
      const remote = window.clariprompt.practice.listenStop();
      const [local, result] = await Promise.allSettled([stopCapture, remote]);
      if (result.status === 'fulfilled' && result.value && alive.current) setVoice(result.value);
      if (result.status === 'rejected') throw result.reason;
      if (local.status === 'rejected') throw local.reason;
    } finally { stoppingVoice.current = false; if (alive.current) { setRecording(false); setVoiceStopping(false); } }
  }
  function stopRecording() { void stopVoice().catch(e => { if (alive.current) setError(intakeError(e)); }); }
  async function startVoice() {
    if (stoppingVoice.current || !alive.current) return;
    if (!(await askConfirm(t('intake.dictationConsent')))) return;
    voiceLines.current.clear(); setVoice('');
    const cap = new DualCapture(chunk => window.clariprompt.practice.sendAudio(chunk.pcm.buffer as ArrayBuffer), { micOnly: true });
    capture.current = cap;
    try { await cap.start(); await window.clariprompt.practice.listenStart(); if (!alive.current) { await stopVoice(); return; } setRecording(true); }
    catch (e) { await cap.stop(); capture.current = null; throw e; }
  }
  async function refreshLinked(source: IntakeSource) {
    if (!source.referenceId || source.kind !== 'text') return;
    let content: string | undefined;
    if (source.referenceId.startsWith('library:')) content = (await window.clariprompt.library.list()).find(v => v.id === source.referenceId!.slice(8))?.content;
    else {
      if (window.clariprompt.workspace) await window.clariprompt.workspace.refreshSource(source.referenceId);
      const w = await window.clariprompt.workflow?.get();
      content = w?.workspace.sources.find(v => v.id === source.referenceId)?.content;
    }
    if (!content) throw Error('This linked source is unavailable. Your saved snapshot is still here; choose whether to keep or remove it.');
    const latest = await api.read(profile.id), savedSource = latest.sources.find(v => v.id === source.id);
    if (!savedSource || savedSource.referenceId !== source.referenceId) throw Error('This source was changed or detached. Reload it before refreshing.');
    await act({ type: 'edit-source', sourceId: source.id, content, expectedRevision: savedSource.revision, keepReference: true });
  }
  async function importExclusions(file: File) {
    if (file.size > 2 * 1024 * 1024) throw Error(t('intake.errInvalid'));
    let data: ExclusionsFile;
    try { data = ExclusionsFile.parse(JSON.parse(await file.text())); } catch { throw Error(t('intake.errInvalid')); }
    // Original exclusion times are kept, so deliberate reintroductions made since then stay valid.
    const exclusions = data.profiles.filter(v => v.profileId === profile.id).flatMap(v => v.exclusions);
    if (!exclusions.length) throw Error(t('intake.importNone'));
    await act({ type: 'import-exclusions', exclusions });
    setNotice(t('intake.importDone'));
  }

  if (!bundle) return <section className="card">
    {error
      ? <><Alert>{error}</Alert><button className="btn" onClick={() => void run(async () => { const b = await api.read(profile.id); update(b); draftRef.current = b.session.draft; setDraft(b.session.draft); }, false)}>{t('common.tryAgain')}</button></>
      : <p role="status">{t('common.loading')}</p>}
  </section>;

  const session = bundle.session, context = selectIntakeContext(bundle), active = session.questions.find(q => q.key === session.activeQuestion);
  const reviewStale = !!review && session.reviewSourceRevision !== session.revision;
  const workSources = workflow?.workspace.sources.filter(v => v.direction !== 'draft') ?? [];
  const canGuide = !active && !session.finished && session.asked.length < 3;
  const organizable = eligibleSources(bundle).filter(v => !isReview(v)).length;
  const blocked = busy && !organizing;
  const omittedFor = (reason: string) => context.omitted.some(v => v.reason === reason);
  const useInCall = () => void run(async () => { if (draftRef.current.trim()) await add(draftRef.current, undefined, 'typed', true); onUseInCall(); });

  const guidanceCard = <>
    <section className="card" aria-labelledby="intake-guidance-title">
      <h2 id="intake-guidance-title" ref={resultHeading} tabIndex={-1}>{session.finished ? t('intake.done') : firstQuestions ? t('intake.firstQuestions') : t('intake.questions')}</h2>
      {session.finished && !!context.text && <button className="btn btn-primary" disabled={busy || recording || demo} onClick={useInCall}>{t('profiles.useInCall')}</button>}
      {active ? <>
        <p className="small muted">{t('intake.questionCount', { count: session.asked.length })}</p>
        <label className="field">
          <span className="field-label">{active.prompt}</span>
          <textarea ref={questionInput} value={answer} rows={4} maxLength={10_000} disabled={busy} onChange={e => { answerRef.current = e.target.value; setAnswer(e.target.value); }} />
        </label>
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" disabled={busy || !answer.trim()} onClick={() => void run(() => respond('answered'))}>{t('intake.answerSave')}</button>
          {(['unknown', 'irrelevant', 'later'] as const).map(d => <button key={d} className="btn btn-ghost" disabled={busy} onClick={() => void run(() => respond(d))}>{t(`intake.${d}`)}</button>)}
        </div>
      </> : <>
        <p className="small muted">{session.finished ? t(context.text ? 'intake.doneHint' : 'intake.empty') : t('intake.guideHint')}</p>
        {canGuide && <button className="btn" disabled={busy || session.quarantined} onClick={() => void run(claim)}>{session.asked.length ? t('intake.next') : t('intake.help')}</button>}
        {!session.finished && session.questions.some(q => ['unknown', 'later', 'answered'].includes(q.disposition)) && <details>
          <summary>{t('intake.updateAnswer')}</summary>
          {session.questions.filter(q => ['unknown', 'later', 'answered'].includes(q.disposition)).map(q => <button className="btn" key={q.key} disabled={busy || session.asked.length >= 3} onClick={() => void run(async () => { await act({ type: 'reopen-question', key: q.key }); })}>{q.prompt}</button>)}
        </details>}
        {session.finished && <button className="btn btn-ghost" disabled={busy || session.quarantined} onClick={() => void run(async () => { await act({ type: 'improve', sessionId: crypto.randomUUID() }); setCaptureOpen(true); })}>{t('intake.improve')}</button>}
      </>}
    </section>
  </>;

  return <div className="stack intake-view" data-screen="profile-intake" aria-busy={busy}>
    <div className="card">
      <label className="field">
        <span className="field-label">{t('profiles.nameAria')}</span>
        <input value={name} maxLength={80} disabled={busy} onChange={e => setName(e.target.value)} />
      </label>
      {name !== profile.name && <button className="btn btn-sm" disabled={busy || !name.trim()} onClick={() => void run(async () => { const savedProfile = await window.clariprompt.profiles.update(profile.id, { name }); setName(savedProfile.name); onSaved(); }, false)}>{t('profiles.saveChanges')}</button>}
      <label className="field" style={{ marginTop: 12 }}>
        <span className="field-label">{t('profiles.typeLabel')}</span>
        <select value={profile.mode} disabled={busy} onChange={e => { const mode = e.target.value; if (isMode(mode)) void run(async () => { await window.clariprompt.profiles.update(profile.id, { mode }); onSaved(); }); }}>
          {Object.values(MODES).map(mode => <option key={mode.id} value={mode.id}>{t(`mode.${mode.id}.label`)}</option>)}
        </select>
      </label>
      <div className="row wrap" style={{ marginTop: 12 }}>
        <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => onDuplicated(await window.clariprompt.profiles.duplicate(profile.id, t('profiles.copyName', { name }))))}><Icon name="copy" size="sm" />{t('profiles.duplicate')}</button>
        <button className="btn btn-sm btn-danger-ghost" disabled={busy} onClick={() => { void askConfirm(t('profiles.deleteConfirm', { name }), { danger: true, confirmLabel: t('common.delete') }).then((ok) => { if (ok) void run(async () => { stopRecording(); await window.clariprompt.profiles.remove(profile.id); onDeleted(); }, false); }); }}>{t('common.delete')}</button>
      </div>
    </div>

    <p role="status" className="small">{busy ? t('common.loading') : notice || saved}{draft && !demo && saved === t('intake.saved') ? ` - ${t('intake.draftOnly')}` : ''}</p>
    {!firstQuestions && <p className="small">{t(context.text ? 'intake.readyState' : 'intake.noContext')}</p>}
    {session.memoryOmitted > 0 && <Alert kind="warn">{t('intake.memoryCapacity')}</Alert>}
    {omittedFor(OMISSION.budget) && <Alert kind="warn">{t('intake.reasonBudget')}</Alert>}
    {omittedFor(OMISSION.partial) && <Alert kind="warn">{t('intake.reasonPartial')}</Alert>}
    {omittedFor(OMISSION.outdated) && <Alert kind="warn">{t('intake.reasonOutdated')}</Alert>}
    {session.historyRestricted && <Alert kind="warn">
      {t('intake.historyNotice', { date: formatDate(session.historyCutoffAt) })}{' '}
      <button className="text-button small" disabled={busy} onClick={() => { void askConfirm(t('intake.historyAllowConfirm')).then((ok) => { if (ok) void run(async () => { await act({ type: 'allow-history' }); }, false); }); }}>{t('intake.historyAllow')}</button>
    </Alert>}

    {error && isCreditError(error) && <NeedCredits state={account.state} />}
    {error && !isCreditError(error) && <>
      <Alert>{error}</Alert>
      <div className="row wrap">
        <button className="btn" onClick={() => void run(async () => { stopRecording(); await act({ type: 'finish' }); }, false)}>{t('intake.finishSaved')}</button>
        <button className="btn" onClick={() => download('ClariPrompt-unsaved-drafts.json', { draft: draftRef.current, answer: answerRef.current, review: reviewRef.current, voice })}>{t('intake.copyDraft')}</button>
        <button className="btn" onClick={() => void run(async () => { setConflict(await api.read(profile.id)); }, false)}>{t('intake.reloadSaved')}</button>
      </div>
    </>}
    {conflict && <section className="card stack">
      <h2>{t('intake.reloadSaved')}</h2>
      <label>{t('intake.keepMine')}<textarea readOnly rows={4} value={[draft, review].filter(Boolean).join('\n\n')} /></label>
      <label>{t('intake.useSaved')}<textarea readOnly rows={4} value={[conflict.session.draft, conflict.session.reviewDraft ?? conflict.session.organized].filter(Boolean).join('\n\n')} /></label>
      <div className="row wrap">
        <button className="btn" onClick={() => void run(async () => { update(conflict); setConflict(null); await flush(); await flushAnswer(); await flushReview(); }, false)}>{t('intake.keepMine')}</button>
        <button className="btn" onClick={() => {
          draftRef.current = conflict.session.draft; setDraft(draftRef.current);
          reviewRef.current = conflict.session.reviewDraft ?? conflict.session.organized; setReview(reviewRef.current);
          answerRef.current = conflict.session.questions.find(q => q.key === conflict.session.activeQuestion)?.answer ?? ''; setAnswer(answerRef.current);
          update(conflict); setConflict(null); setError('');
        }}>{t('intake.useSaved')}</button>
      </div>
    </section>}

    {(session.quarantined || bundle.sources.some(v => v.restored)) && <section className="card">
      <h2>{t('intake.restore')}</h2>
      <p>{t('intake.restoreHint')}</p>
      <div className="stack-sm">
        {bundle.sources.filter(v => v.restored || session.quarantined).map(v => <label className="check-row" key={v.id}>
          <input type="checkbox" checked={restoreIds.includes(v.id)} onChange={e => setRestoreIds(ids => e.target.checked ? [...ids, v.id] : ids.filter(sid => sid !== v.id))} />{v.title}
        </label>)}
        <button className="btn btn-primary" disabled={busy || !restoreIds.length} onClick={() => void run(async () => { await act({ type: 'activate', sourceIds: restoreIds }); setRestoreIds([]); }, false)}>{t('intake.activateSelected')}</button>
      </div>
    </section>}

    {firstQuestions && guidanceCard}
    <details className="card" open={captureOpen} onToggle={e => { const open = e.currentTarget.open; if (open && open !== captureOpen && guidingRef.current) setGuidingBoth(false); setCaptureOpen(open); }}>
      <summary>{firstQuestions ? t('intake.captureInstead') : t('intake.capture')}</summary>
      <section aria-labelledby="intake-capture-title">
        <h2 id="intake-capture-title" ref={heading} tabIndex={-1} className="visually-hidden">{t('intake.capture')}</h2>
        <p id="intake-hint" className="small muted">{t('intake.hint')}</p>
        <textarea aria-labelledby="intake-capture-title" aria-describedby="intake-hint" rows={6} maxLength={200_000} value={draft} disabled={busy || recording} placeholder={t('intake.placeholder')} onChange={e => { draftRef.current = e.target.value; setDraft(e.target.value); setSaved(t('intake.unsaved')); }} />
        <label className="field" style={{ marginTop: 12 }}>
          <span className="field-label">{t('intake.privacy')}</span>
          <select id="intake-source-policy" value={policy.processing} disabled={busy} onChange={e => { const next = { ...policy, processing: e.target.value as UsePolicy['processing'] }; setPolicy(next); void run(async () => { await act({ type: 'capture-policy', policy: next }); }, false); }}>
            <option value="allowed">{t('intake.ai')}</option>
            <option value="local-only">{t('intake.local')}</option>
          </select>
        </label>
        <p className="tiny muted">{t('intake.privacyHint')}</p>
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" disabled={busy || demo || !draft.trim() || session.quarantined} onClick={() => void run(() => add(draft, undefined, 'typed', true))}>{t('intake.save')}</button>
          <button className="btn" disabled={busy || session.quarantined} onClick={() => void run(async () => { const result = await api.addFiles(profile.id, policy); update(result.bundle); if (result.skipped.length) setError(result.skipped.join('\n')); onSaved(); })}><Icon name="file" size="sm" />{t('profiles.attach')}</button>
          <button className="btn btn-ghost" disabled={busy || recording || voiceStopping} onClick={() => void run(startVoice)}>{t('intake.voice')}</button>
          {!draft.trim() && !bundle.sources.length && <button className="btn btn-ghost" disabled={busy} onClick={() => { const text = t('intake.sampleText'); setDemo(true); draftRef.current = text; setDraft(text); }}>{t('intake.sample')}</button>}
          {demo && <><p role="note">{t('intake.demoHint')}</p><button className="btn" onClick={() => { setDemo(false); draftRef.current = ''; setDraft(''); }}>{t('common.discard')}</button></>}
        </div>
        <p className="tiny muted">{t('intake.voiceHint')}</p>
        {voiceStopping && <p role="status">{t('common.loading')}</p>}
        {recording && <button className="btn btn-danger" onClick={stopRecording}>{t('intake.voiceStop')}</button>}
        {voice && <div className="stack-sm">
          <label className="field"><span>{t('intake.voiceTranscript')}</span><textarea rows={5} value={voice} maxLength={200_000} onChange={e => setVoice(e.target.value)} /></label>
          <div className="row wrap">
            <button className="btn" disabled={recording || busy} onClick={() => { draftRef.current = [draftRef.current, voice].filter(Boolean).join('\n\n'); setDraft(draftRef.current); setVoice(''); }}>{t('intake.voiceUse')}</button>
            <button className="btn btn-ghost" disabled={recording} onClick={() => setVoice('')}>{t('common.discard')}</button>
          </div>
        </div>}
        <div className="row wrap" style={{ marginTop: 18 }}>
          <button className="btn" disabled={busy || recording || session.quarantined || !organizable} onClick={() => void organizeNow()}><Icon name="wand" size="sm" />{t('intake.organize')}</button>
          <button className="btn" disabled={blocked || demo || recording} onClick={() => void finish().catch(e => { if (alive.current) setError(intakeError(e)); })}>{t('intake.finish')}</button>
          {!!context.text && !session.quarantined && !session.finished && <button className="btn btn-primary" disabled={busy || demo || recording} onClick={() => void finish(true)}>{t('profiles.useInCall')}</button>}
        </div>
        <p className="tiny muted">{t('intake.cost')} {t('intake.costPreview', { count: Math.max(1, Math.ceil(organizable / 50)) })}</p>
        {needCredits && <div style={{ marginTop: 10 }}><NeedCredits state={account.state} /></div>}
        {session.job && <p role="status" className="small">{session.job.state === 'applied' ? t('intake.saved') : session.job.error || t('profiles.statusBusyTitle')}</p>}
      </section>
    </details>

    {!firstQuestions && guidanceCard}

    {!!(session.organized || review || session.reviewDraft !== null) && <section className="card" data-intake-review>
      <h2 id="intake-review-title">{t('intake.review')}</h2>
      <p id="intake-review-hint" className="small muted">{t('intake.reviewHint')}</p>
      {reviewStale && <Alert kind="warn">{t('intake.reviewChanged')}</Alert>}
      {session.organizedTruncated && <Alert kind="warn">{t('intake.organizedTruncated')}</Alert>}
      {session.reviewDraft !== null && session.reviewDraft !== session.organized && !!session.organized && <button className="btn" disabled={busy} onClick={() => { void askConfirm(t('common.unsavedLeave')).then((ok) => { if (ok) void run(async () => { await act({ type: 'review-use-latest', expectedRevision: current.current!.session.reviewRevision }); }); }); }}>{t('intake.useLatest')}</button>}
      {session.conflicts.length > 0 && <Alert kind="warn"><ul>{session.conflicts.map((v, i) => <li key={i}>{v}</li>)}</ul></Alert>}
      <KnowledgeEditor value={review} headingId="intake-review-title" describedBy="intake-review-hint" maxLength={120_000} disabled={busy} onChange={value => { reviewRef.current = value; setReview(value); }} />
      <p role="status" className="tiny muted">{t(review === (session.reviewDraft ?? session.organized) ? 'intake.saved' : 'intake.unsaved')}</p>
      <button className="btn" disabled={busy || !review.trim() || session.quarantined} onClick={() => void run(async () => {
        const b = current.current!; const stale = b.session.reviewSourceRevision !== b.session.revision;
        if (stale && !(await askConfirm(t('intake.reviewChanged')))) return;
        await act({ type: 'save-review', operationId: crypto.randomUUID(), expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy, acknowledgeChanges: stale });
      })}>{t('intake.accept')}</button>
    </section>}

    <details className="card" open={memoryOpen} onToggle={e => setMemoryOpen(e.currentTarget.open)}>
      <summary>{t('intake.memory')}</summary>
      <section>
        <p className="small muted">{t('intake.memoryHint')}</p>
        <label className="field"><span className="field-label">{t('intake.search')}</span><input type="search" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} /></label>
        <div className="stack" style={{ marginTop: 12 }}>
          {sources.slice(0, visibleSources).map(source => <IntakeSourceCard key={source.id} source={source} included={context.included.some(v => v.id === source.id)} disabled={busy}
            onAction={action => run(async () => { await act(action); }, !['remove-source', 'forget', 'clear-history'].includes(action.type))}
            onRefresh={() => run(() => refreshLinked(source))} />)}
        </div>
        {sources.length > visibleSources && <button className="btn btn-ghost" onClick={() => setVisibleSources(n => Math.min(n + 10, 100))}>{t('intake.showMore')}</button>}
        <details style={{ marginTop: 16 }}>
          <summary>{t('intake.context')}</summary>
          <p>{t('intake.included', { count: context.included.length })}</p>
          {!context.text && <p>{t('intake.noContext')}</p>}
          <ul>{context.omitted.map((v, i) => <li key={`${v.id}:${i}`}>{v.title}: {omissionReason(v.reason)}</li>)}</ul>
        </details>
        {workflow && <label className="check-row" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={workflow.intelligence.automation.learnFromCalls} disabled={busy} onChange={e => { const checked = e.target.checked; void run(async () => { setWorkflow(await window.clariprompt.workflow!.act({ type: 'intelligence-options', options: { ...workflow.intelligence.automation, learnFromCalls: checked } })); }); }} />{t('intake.learning')}
        </label>}
      </section>
    </details>

    {(library.length > 0 || workSources.length > 0) && <details className="card">
      <summary>{t('intake.reuse')}</summary>
      {library.length > 0 && <div className="row wrap" style={{ marginTop: 12 }}>
        <select aria-label={t('intake.chooseSaved')} value={selectedLibrary} onChange={e => setSelectedLibrary(e.target.value)}>
          <option value="">{t('intake.chooseSaved')}</option>
          {library.map(v => <option key={v.id} value={v.id}>{v.title}</option>)}
        </select>
        <button className="btn" disabled={busy || !selectedLibrary} onClick={() => void run(async () => {
          const item = library.find(v => v.id === selectedLibrary)!; const now = Date.now(), id = crypto.randomUUID();
          await act({ type: 'capture', operationId: id, sources: [IntakeSource.parse({ id, profileId: profile.id, title: item.title, kind: item.kind, content: item.content, policy, revision: 1, createdAt: now, updatedAt: now, origin: 'library', referenceId: `library:${item.id}` })] });
          setSelectedLibrary('');
        })}>{t('intake.addSelected')}</button>
      </div>}
      {workSources.length > 0 && <div className="row wrap" style={{ marginTop: 12 }}>
        <select aria-label={t('intake.chooseWork')} value={selectedWork} onChange={e => setSelectedWork(e.target.value)}>
          <option value="">{t('intake.chooseWork')}</option>
          {workSources.map(v => <option key={v.id} value={v.id}>{v.title}</option>)}
        </select>
        <button className="btn" disabled={busy || !selectedWork} onClick={() => void run(async () => { const item = workSources.find(v => v.id === selectedWork)!; await add(item.content, item.title, 'connected', false, item.id); setSelectedWork(''); })}>{t('intake.addSelected')}</button>
      </div>}
    </details>}

    <details className="card">
      <summary>{t('intake.storage')}</summary>
      {legacyDraft && <button className="btn" disabled={busy} onClick={() => void run(async () => { draftRef.current = [draftRef.current, legacyDraft].filter(Boolean).join('\n\n'); setDraft(draftRef.current); await flush(); prefs.set(`guide.${profile.id}`, ''); setLegacyDraft(''); })}>{t('intake.recoverDraft')}</button>}
      {storage !== null && <p className="small muted">{t(storage ? 'intake.storageProtected' : 'intake.storageBestEffort')}</p>}
      <p className="small muted">{t('intake.exclusionsHint')}</p>
      {window.clariprompt.backup && <div className="row wrap">
        <button className="btn" onClick={() => void run(async () => { await window.clariprompt.backup!.export(); }, false)}>{t('backup.save')}</button>
        <button className="btn" onClick={() => void run(async () => { setNotice(await window.clariprompt.backup!.import()); update(await api.read(profile.id)); onSaved(); }, false)}>{t('backup.restore')}</button>
      </div>}
      <div className="row wrap">
        <button className="btn" onClick={() => download('ClariPrompt-memory-exclusions.json', { app: 'clariprompt-exclusions', version: 1, exportedAt: Date.now(), profiles: [{ profileId: profile.id, exclusions: session.exclusions }] })}>{t('intake.exclusions')}</button>
        <label className="field"><span>{t('intake.importExclusions')}</span><input type="file" accept=".json,application/json" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void run(() => importExclusions(file)); e.target.value = ''; }} /></label>
      </div>
    </details>
  </div>;
}
