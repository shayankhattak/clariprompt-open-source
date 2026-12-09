import { Readiness, SetupChecklist } from './LivePreparation';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { LIMITS } from '@clariprompt/shared/api';
import { CONSENT_VERSION, needsConsent } from '@clariprompt/shared/consent';
import { canPurchase, isWeb } from '../bridge';
import { acceleratorKeys, DEFAULT_HOTKEYS, type AppSettings, type HotkeyAction, type StreamHealth } from '@clariprompt/shared/types';
import { t } from '../i18n';
import { tx } from '../i18n/rich';
import type { EchoStatus, LiveNotes, Profile, Source, Suggestion, Tier, TranscriptLineView } from '@clariprompt/shared/types';

import { creditsLeft, NeedCredits, outOfCredits, shownCredits, useAccount } from './account';
import { CoachingPanel } from './CoachingPanel';
import type { Navigate } from './App';
import { DualCapture } from '../capture';
import { JobDescriptionDialog } from './JobDescriptionDialog';
import { cleanError, mergeLine, mergeSuggestion } from '../liveState';
import { CallWorkspace } from './CallWorkspace';
import { useCueMode } from './SuggestionCard';
import { SampleCall } from './SampleCall';
import { SummaryPanel } from './SummaryPanel';
import { LiveIntelligence } from './LiveIntelligence';
import type { PreparedMeeting } from '@clariprompt/shared/workflow';
import { Alert, Icon, Keys, levelPct, markSetup, PageHead, prefs, setHotkeysShown, TierPicker, useSetupStep, withKeys } from './ui';


type Status = 'idle' | 'starting' | 'live' | 'stopping';

/** Browser app: shown when the shared tab or screen has been silent since the call started. */
const NO_SOUND = () => t('live.noSound');

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Input level meters. They update on their own clock, so the rest of the screen doesn't re-render 20 times a second. */
function Meters({ levels, streams }: { levels: RefObject<Record<Source, number>>; streams: Partial<Record<Source, StreamHealth>> }) {
  const [shown, setShown] = useState<Record<Source, number>>({ me: 0, them: 0 });
  useEffect(() => {
    const timer = setInterval(() => setShown({ ...(levels.current ?? { me: 0, them: 0 }) }), 100);
    return () => clearInterval(timer);
  }, [levels]);
  return (
    <>
      {(['me', 'them'] as const).map((s) => (
        <span key={s} className="meter-group" title={`${s === 'me' ? t('live.yourMic') : t('live.callAudio')}: ${shown[s] > 0.003 ? t('workspace.signal') : t('workspace.quiet')}`}>
          <span style={{ color: `var(--${s})` }}>{s === 'me' ? t('live.you') : t('common.them')}</span>
          <span className="audio-wave" aria-hidden="true">{Array.from({ length: 13 }, (_, i) => <i key={i} style={{ height: `${Math.max(3, levelPct(shown[s]) * (0.25 + 0.75 * Math.sin((i + 1) * 1.8) ** 2) * 0.28)}px`, background: `var(--${s})` }} />)}</span>{streams[s]?.state === 'stopped' || streams[s]?.state === 'reconnecting'
            ? <span className="tiny meter-warn">{streams[s]?.state === 'stopped' ? t('workspace.stopped') : t('workspace.reconnecting')}</span>
            : <span className="visually-hidden">{shown[s] > 0.003 ? t('workspace.signal') : t('workspace.quiet')}</span>}
        </span>
      ))}
    </>
  );
}

export function LiveView({
  visible,
  onNavigate,
  onRunningChange,
  prepared,
  onPreparedConsumed,
}: {
  visible: boolean;
  onNavigate: Navigate;
  onRunningChange: (running: boolean) => void;
  prepared?: PreparedMeeting | null;
  onPreparedConsumed?: () => void;
}) {
  const account = useAccount();
  const [status, setStatus] = useState<Status>('idle');
  const [lines, setLines] = useState<TranscriptLineView[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [notes, setNotes] = useState<LiveNotes | null>(null);
  const levels = useRef<Record<Source, number>>({ me: 0, them: 0 });
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [streams, setStreams] = useState<Partial<Record<Source, StreamHealth>>>({});
  const [reconnecting, setReconnecting] = useState(false);
  const [notice, setNotice] = useState('');
  const [echo, setEcho] = useState<EchoStatus>({ speakers: false, dismissed: false }); // on speakers: offer headphones
  const [meetingEnded, setMeetingEnded] = useState(''); // desktop: the call window closed while still listening
  const [hint, setHint] = useState(''); // browser app: sharing problems
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profilesReady, setProfilesReady] = useState(false);
  const [profileId, setProfileId] = useState(() => prefs.get('live.profileId'));
  const [context, setContext] = useState(() => prefs.get('live.context'));
  const [sessionOnly, setSessionOnly] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [tier, setTier] = useState<Tier>('fast');
  const [callProfile, setCallProfile] = useState<Profile | null>(null); // profile of the current/last call
  const [summaryFor, setSummaryFor] = useState(0); // bump to show a new summary panel
  const [jdOpen, setJdOpen] = useState(false);
  const [cues, setCues] = useCueMode();
  const [startedAt, setStartedAt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [counterpart, setCounterpart] = useState(() => prefs.get('live.counterpart'));
  const [counterparts, setCounterparts] = useState<string[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [meeting, setMeeting] = useState(''); // a meeting app the user was notified about
  const [sent, setSent] = useState<{ ok: boolean; message: string }[]>([]); // automatic Slack / webhook sends
  const [needCredits, setNeedCredits] = useState(false); // Start was pressed with an empty balance
  const [startBalance, setStartBalance] = useState<number | null>(null); // to show what this call has used
  const audioTested = useSetupStep('audio');
  const [hasCalls, setHasCalls] = useState<boolean | null>(null); // first-call guidance stays until a call is saved
  const checklistDismissed = useSetupStep('dismissed');
  const sampleSeen = useSetupStep('sample');
  const [sampleOpen, setSampleOpen] = useState(false);
  const [transcriptOnly, setTranscriptOnly] = useState(false); // first run: chose to start without a profile
  const [consentChecked, setConsentChecked] = useState(false); // this account's one-time consent confirmation, ticked
  const [consentMissing, setConsentMissing] = useState(false); // Start was pressed before confirming
  const [disclosureCopied, setDisclosureCopied] = useState(false);
  const mustConfirm = needsConsent(account.state.account?.consentAck);
  const scheduled = useRef<PreparedMeeting | null>(null);
  useEffect(() => {
    if (!prepared) return;
    if (statusRef.current !== 'idle') { setError(t('live.stopFirst')); onPreparedConsumed?.(); return; }
    newCall();
    scheduled.current = prepared;
    setProfileId(prepared.profileId); setContext(prepared.context); setCounterpart(prepared.counterpart);
    prefs.set('live.profileId', prepared.profileId);
    setTranscriptOnly(!prepared.profileId);
    onPreparedConsumed?.();
  }, [prepared]);

  const web = isWeb();
  const platform = window.clariprompt.platform;
  const heardThem = useRef(false);
  const capture = useRef<DualCapture | null>(null);
  const startRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => void>(() => {});
  const statusRef = useRef<Status>('idle');
  statusRef.current = status;

  const profile = profiles.find((p) => p.id === profileId);
  const running = status === 'live' || status === 'stopping';

  useEffect(() => onRunningChange(running), [running, onRunningChange]);

  useEffect(() => {
    if (status !== 'live') return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(s);
      if (web) setHint((h) => (!heardThem.current && s >= 20 ? NO_SOUND() : h === NO_SOUND() ? '' : h));
    }, 1000);
    return () => clearInterval(t);
  }, [status, startedAt, web]);

  const reloadProfiles = () =>
    window.clariprompt.profiles.list().then((list) => {
      setProfiles(list);
      setProfilesReady(true);
      // A new user's first profile is selected for them; an explicit "No profile" choice (saved) is kept.
      setProfileId((cur) => (list.some((p) => p.id === cur) ? cur : cur === '' && prefs.has('live.profileId') ? '' : (list[0]?.id ?? '')));
    }).catch((e) => setError(cleanError(e)));

  const changeTier = async (t: Tier) => {
    setTier(t); // instant feedback; the main process saves it and applies it to a running call
    try {
      setTier((await window.clariprompt.live.setTier(t)).tier);
    } catch (e) {
      setError(cleanError(e));
    }
  };

  const hotkey = (a: HotkeyAction) => settings?.hotkeys?.[a] ?? (web ? '' : DEFAULT_HOTKEYS[a]);

  useEffect(() => {
    if (!visible) return;
    // Another screen may have chosen the profile ("Use in a call" on Profiles).
    if (prefs.has('live.profileId')) setProfileId(prefs.get('live.profileId'));
    window.clariprompt.settings.get().then((s) => { setTier(s.tier); setSettings(s); setHotkeysShown(s.hotkeys); }).catch((e) => setError(cleanError(e)));
    void reloadProfiles();
    window.clariprompt.calls.counterparts().then(setCounterparts).catch(() => setCounterparts([]));
    window.clariprompt.calls.list('', { limit: 1 }).then((l) => setHasCalls(l.length > 0)).catch(() => setHasCalls(null));
  }, [visible]);

  useEffect(() => { if (!outOfCredits(account.state)) setNeedCredits(false); }, [account.state]);

  // While listening, refresh the balance now and then so the sidebar and "used so far" stay current.
  useEffect(() => {
    if (status !== 'live') return;
    const timer = setInterval(() => void account.refresh().catch(() => undefined), 45_000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    const offs = [
      window.clariprompt.live.onUpdate((u) => setLines((prev) => mergeLine(prev, u))),
      window.clariprompt.live.onSuggestion((s) => setSuggestions((prev) => mergeSuggestion(prev, s))),
      window.clariprompt.live.onNotes(setNotes),
      window.clariprompt.live.onTier(setTier),
      window.clariprompt.live.onError((m) => setError(m)),
      window.clariprompt.live.onNotice((m) => setNotice(m)),
      window.clariprompt.live.onStream((h) => setStreams((prev) => ({ ...prev, [h.source]: h }))),
      window.clariprompt.live.onEcho?.(setEcho) ?? (() => {}),
      window.clariprompt.live.onMeetingEnded?.((app) => statusRef.current === 'live' && setMeetingEnded(app)) ?? (() => {}),
      window.clariprompt.live.onTranslation((t) => setTranslations((prev) => ({ ...prev, [t.id]: t.text }))),
      // The user clicked a "call detected" notification: that click is the go-ahead to start listening.
      window.clariprompt.live.onMeeting?.((app) => {
        if (statusRef.current !== 'idle') return;
        startRef.current();
        setMeeting(app);
      }) ?? (() => {}),
      window.clariprompt.integrations?.onResult((r) => r.automatic && setSent((prev) => [...prev, { ok: r.ok, message: r.message }].slice(-3))) ?? (() => {}),
      window.clariprompt.live.onRequestStop(() => stopRef.current()), // Stop pressed in the overlay
      // The start/stop shortcut, from any app.
      window.clariprompt.live.onToggle(() => (statusRef.current === 'idle' ? startRef.current() : statusRef.current === 'live' && stopRef.current())),
    ];
    return () => {
      offs.forEach((off) => off());
      void capture.current?.stop();
    };
  }, []);

  /** A ready-made line for the meeting chat, so telling everyone takes one paste. */
  async function copyDisclosure() {
    try {
      await navigator.clipboard.writeText(t('live.disclosureMessage'));
      setDisclosureCopied(true);
      setTimeout(() => setDisclosureCopied(false), 2500);
    } catch {
      setError(t('live.disclosureCopyFailed'));
    }
  }

  async function start(takeover = false) {
    if (statusRef.current !== 'idle') return;
    // Check the balance before anything opens: in the browser the share dialog would appear first otherwise.
    if (outOfCredits(account.state)) {
      setError('');
      setNeedCredits(true);
      return;
    }
    // Every path to listening (Start, the shortcut, a "call detected" notification) passes here: an account that has not
    // confirmed it will tell participants and get their agreement cannot start, and the confirmation is recorded first.
    if (mustConfirm) {
      if (!consentChecked) {
        setConsentMissing(true);
        void window.clariprompt.window.showMain().catch(() => undefined);
        return;
      }
      try {
        const st = await window.clariprompt.account.acknowledgeConsent(CONSENT_VERSION);
        account.set(st);
        if (needsConsent(st.account?.consentAck)) throw new Error(t('live.consentFailed'));
      } catch (e) {
        setError(cleanError(e));
        return;
      }
    }
    setNeedCredits(false);
    setError('');
    setNotice('');
    setEcho({ speakers: false, dismissed: false });
    setMeetingEnded('');
    setHint('');
    heardThem.current = false;
    setSavedTo(null);
    setLines([]);
    setSuggestions([]);
    setNotes(null);
    setTranslations({});
    setStreams({});

    setSent([]);
    setSummaryFor(0);
    setStatus('starting');
    prefs.set('live.profileId', profileId);
    if (!sessionOnly) { prefs.set('live.context', context); prefs.set('live.counterpart', counterpart); }
    const options = { takeover, counterpart: counterpart.trim(), sessionOnly };
    let captureEnded = false;
    try {
      const cap = new DualCapture(
        (c) => {
          window.clariprompt.live.sendAudio(c.source, c.pcm.buffer as ArrayBuffer);
          if (c.source === 'them' && c.rms > 0.003) heardThem.current = true;
          levels.current[c.source] = c.rms;
        },
        {
          picker: web,
          micDeviceId: settings?.micDeviceId ?? '',
          onMicSwitched: (name) => setNotice(t('live.micSwitched', { name })),
          onEnded: (source) => {
            captureEnded = true;
            setHint(source === 'me' ? t('live.micLost') : t('live.shareStopped'));
            stopRef.current();
          },
        },
      );
      if (web) {
        // Browser app: the sharing dialog has to open straight from this click, so audio comes first.
        await cap.start();
        try {
          await window.clariprompt.live.start(profileId, context, options);
        } catch (e) {
          await cap.stop();
          throw e;
        }
      } else {
        await window.clariprompt.live.start(profileId, context, options);
        try {
          await cap.start();
        } catch (e) {
          await window.clariprompt.live.stop();
          throw e;
        }
      }
      if (captureEnded) {
        await cap.stop();
        await window.clariprompt.live.stop();
        throw new Error(t('live.audioLost'));
      }
      capture.current = cap;
      setCallProfile(profile ?? null);
      setStartedAt(Date.now());
      setElapsed(0);
      setStartBalance(creditsLeft(account.state));
      setStatus('live');
    } catch (e) {
      setError(cleanError(e));
      setStatus('idle');
    }
  }

  async function stop() {
    if (!capture.current) return;
    setStatus('stopping');
    await capture.current.stop();
    capture.current = null;
    levels.current = { me: 0, them: 0 };
    setStreams({});
    setMeeting('');
    setMeetingEnded('');
    try {
      const file = await window.clariprompt.live.stop();
      if (sessionOnly) { setLines([]); setSuggestions([]); setNotes(null); setTranslations({}); setContext(''); setCounterpart(''); setCallProfile(null); }
      setSavedTo(file);
      if (file) {
        if (scheduled.current && window.clariprompt.workflow) {
          await window.clariprompt.workflow.act({ type: 'link', callId: file, meetingId: scheduled.current.meetingId, contactId: scheduled.current.contactId }).catch(e => setError(cleanError(e)));
        }
        scheduled.current = null;
        setSummaryFor((n) => n + 1); // something was said: offer a summary (automatic with a profile)
        setHasCalls(true);
      }
    } catch (e) {
      setError(cleanError(e));
    }
    setStatus('idle');
    void account.refresh(); // show the credits this call used
  }
  startRef.current = () => void start();
  stopRef.current = () => void stop();

  /** Leave the finished call's results (they stay in History) and prepare the next call. */
  function newCall() {
    scheduled.current = null;
    setSavedTo(null);
    setSummaryFor(0);
    setLines([]);
    setSuggestions([]);
    setNotes(null);
    setTranslations({});
    setSent([]);
    setError('');
    setHint('');
    document.getElementById('main')?.scrollTo({ top: 0 });
  }

  /** Post-call page: scroll to a section (opening the transcript when that is the target). */
  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (el instanceof HTMLDetailsElement) el.open = true;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const closeSample = () => {
    markSetup('sample');
    setSampleOpen(false);
  };

  async function reconnect(takeover = false) {
    setReconnecting(true);
    try {
      await window.clariprompt.live.reconnect(takeover);
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setReconnecting(false);
    }
  }

  async function togglePin() {
    await window.clariprompt.window.setAlwaysOnTop(!pinned);
    setPinned(!pinned);
  }

  const stoppedStreams = Object.values(streams).filter((h): h is StreamHealth => h?.state === 'stopped');
  const reconnectingStreams = Object.values(streams).filter((h): h is StreamHealth => h?.state === 'reconnecting');
  const sideName = (s: Source) => (s === 'me' ? t('live.yourMic') : t('live.callAudio'));
  // A finished call's results replace the setup until "Start another call" (or the start shortcut).
  const finished = !running && !!savedTo;
  // First run, no profile yet: the sample call and the three setup steps, without the call form.
  const firstRun = profilesReady && profiles.length === 0 && !checklistDismissed && !transcriptOnly;
  const sampleVisible = sampleOpen || (firstRun && !sampleSeen && !scheduled.current);
  const showChecklist = profilesReady && (profiles.length === 0 || hasCalls === false) && !checklistDismissed;

  const callGrid = (running || finished) && (
    <CallWorkspace key={startedAt} lines={lines} suggestions={suggestions} notes={notes} profile={callProfile}
      running={running} cues={cues} onCues={setCues} translations={translations} onError={setError} />
  );

  if (finished) {
    return (
      <div className="page finished-page">
        <PageHead title={t('live.finished')} sub={t('live.finishedSub')}>
          <button className="btn btn-gradient" onClick={newCall}>
            <Icon name="mic" size="sm" /> {t('live.another')}
          </button>
        </PageHead>
        <div style={{ marginBottom: 16 }}>
          <Alert kind="success">
            {t('live.saved')}{' '}
            <button type="button" className="text-button" onClick={() => onNavigate('history')}>{t('live.openHistory')}</button>
          </Alert>
        </div>
        {error && <div style={{ marginBottom: 16 }}><Alert>{error}</Alert></div>}
        {hint && <div style={{ marginBottom: 16 }}><Alert kind="warn">{hint}</Alert></div>}
        <nav className="jump-nav" aria-label={t('live.jumpAria')}>
          {summaryFor > 0 && <button type="button" className="chip" onClick={() => jump('post-summary')}>{t('summary.title')}</button>}
          <button type="button" className="chip" onClick={() => jump('post-coaching')}>{t('coach.title')}</button>
          <button type="button" className="chip" onClick={() => jump('post-transcript')}>{t('live.transcript')}</button>
        </nav>
        {summaryFor > 0 && (
          /* With a profile the summary is written straight away; a transcript-only call gets it on request. */
          <div id="post-summary" className="jump-target"><SummaryPanel key={summaryFor} callId={savedTo ?? undefined} profile={callProfile} load={(tier) => window.clariprompt.live.summarize(tier)} autoLoad={!!callProfile} /></div>
        )}
        {sent.map((r, i) => (
          <div key={i} style={{ marginTop: 12 }}>
            <Alert kind={r.ok ? 'success' : 'warn'}>
              {r.message}{!r.ok && <> <button type="button" className="text-button" onClick={() => onNavigate('settings', 'integrations')}>{t('live.checkIntegrations')}</button></>}
            </Alert>
          </div>
        ))}
        <div id="post-coaching" className="jump-target" style={{ marginTop: 16 }}>
          <CoachingPanel lines={lines.filter((l) => l.final).map((l, i) => ({ source: l.source, text: l.text, at: i }))} />
        </div>
        <details id="post-transcript" className="card post-transcript jump-target">
          <summary>{t('live.transcriptAndNotes', { count: lines.filter((l) => l.final).length })}</summary>
          {callGrid}
        </details>
      </div>
    );
  }

  return (
    <div className={`page ${running ? 'live-page' : 'call-setup-page'}`}>
      {running && <header className="session-header"><div><div className="eyebrow">{t('workspace.session')}</div><h1>{callProfile?.name ?? t('live.transcript')}</h1>{context && <p className="muted">{context}</p>}</div><span className={`badge ${stoppedStreams.length ? 'danger' : reconnectingStreams.length ? 'warn' : 'teal'}`} role="status">{stoppedStreams.length ? t('ov.streamStopped') : reconnectingStreams.length ? t('ov.streamReconnecting') : t('workspace.connected')}</span></header>}
      {!running && (
        <>
          <PageHead title={firstRun ? t('live.welcome') : t('live.title')} sub={firstRun ? t('live.welcomeSub') : t('live.sub')} />
          {scheduled.current && <div style={{ marginBottom: 16 }}><Alert kind="success">{scheduled.current.counterpart ? t('live.preparedFor', { name: scheduled.current.counterpart }) : t('live.preparedForAny')} <button className="text-button" onClick={() => { scheduled.current = null; setContext(''); setCounterpart(''); }}>{t('live.clearPrepared')}</button></Alert></div>}
          {sampleVisible && (
            <div style={{ marginBottom: 20 }}>
              {/* Watched once: it won't open by itself again, but stays here until closed. */}
              <SampleCall onFinished={() => { setSampleOpen(true); markSetup('sample'); }}>
                {profiles.length === 0 && !showChecklist && (
                  <button className="btn btn-primary" onClick={() => { closeSample(); onNavigate('profiles'); }}>
                    <Icon name="plus" size="sm" /> {t('onboarding.create')}
                  </button>
                )}
                <button className="btn btn-ghost" onClick={closeSample}>{t('common.close')}</button>
              </SampleCall>
            </div>
          )}
          {showChecklist && (
            <SetupChecklist
              profiles={profiles}
              hasCalls={hasCalls}
              onNavigate={onNavigate}
              sampleOpen={sampleVisible}
              onSample={() => (sampleVisible ? closeSample() : setSampleOpen(true))}
            />
          )}
          {firstRun && (
            <p className="small muted">
              <button type="button" className="text-button" onClick={() => setTranscriptOnly(true)}>{t('live.firstRunSkip')}</button>
            </p>
          )}
          {meeting && status === 'idle' && (
            <div style={{ marginBottom: 16 }}>
              <Alert kind="success">
                {t('live.meetingDetected', { app: meeting })}{' '}
                <button type="button" className="text-button" onClick={() => setMeeting('')}>{t('common.dismiss')}</button>
              </Alert>
            </div>
          )}
          {!firstRun && <div className="live-setup">
            <div className="card setup-card">
              <div className="eyebrow">{t('live.step')}</div>
              <h2>{t('live.question')}</h2>
              <p className="muted setup-intro">{t('live.intro')}</p>
              <div>
                <label className="field">
                  <span className="field-label">{t('live.profile')}</span>
                  <select value={profileId} onChange={(e) => { setProfileId(e.target.value); prefs.set('live.profileId', e.target.value); }}>
                    <option value="">{t('live.noProfile')}</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name === t(`mode.${p.mode}.label`) ? p.name : `${p.name} · ${t(`mode.${p.mode}.label`)}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="precall-review"><span><Icon name="folder" size="sm" />{profile?.name ?? t('live.noProfile')}</span><span><Icon name="chat" size="sm" />{context.trim() || t('workspace.noPurpose')}</span><span className={audioTested ? 'is-ok' : ''}><Icon name={audioTested ? 'check' : 'mic'} size="sm" />{audioTested ? t('workspace.audioChecked') : t('workspace.checkAudio')}</span>{sessionOnly && <span><Icon name="lock" size="sm" />{t('intake.sessionOnly')}</span>}</div>
              <div className="capture-notice">
                <Icon name="mic" size="sm" />
                <div>
                  <p>{t('live.consent')}{platform.screen ? ` ${t('live.consentScreen')}` : ''}</p>
                  {mustConfirm && (
                    <label className={`consent-check${consentMissing ? ' is-missing' : ''}`}>
                      <input id="live-consent" type="checkbox" checked={consentChecked} onChange={(e) => { setConsentChecked(e.target.checked); if (e.target.checked) setConsentMissing(false); }} />
                      <span>{t('live.consentAck')}</span>
                    </label>
                  )}
                  {mustConfirm && consentMissing && <p className="consent-missing" role="alert">{t('live.consentRequired')}</p>}
                  <div className="consent-actions">
                    <button type="button" className="text-button" onClick={() => void copyDisclosure()}>{disclosureCopied ? t('live.disclosureCopied') : t('live.copyDisclosure')}</button>
                    <button type="button" className="text-button" onClick={() => void window.clariprompt.web.open('consent')}>{t('live.consentRules')}</button>
                  </div>
                </div>
              </div>
              {web && platform.live && (
                <div className="capture-notice"><Icon name="layers" size="sm" /><p>{tx('live.webShare', { tab: <strong>{t('live.webShare.tab')}</strong>, tabAudio: <strong>{t('live.webShare.tabAudio')}</strong>, screen: <strong>{t('live.webShare.screen')}</strong>, systemAudio: <strong>{t('live.webShare.systemAudio')}</strong> })}</p></div>
              )}
              {!platform.live && (
                <div style={{ marginTop: 14 }}><Alert kind="warn">{t('live.needsBrowser')}</Alert></div>
              )}
              <div className="start-row">
                <button id="live-start" className="btn btn-gradient btn-lg" onClick={() => void start()} disabled={status === 'starting' || !platform.live}>
                  {status === 'starting' ? <span className="spinner" /> : <Icon name="mic" />}
                  {status === 'starting' ? t('live.connecting') : t('live.start')}
                </button>
                {hotkey('toggle') && (
                  <span className="small muted">
                    {tx(web ? 'live.orPressHere' : 'live.orPress', { keys: <Keys accelerator={hotkey('toggle')} /> })}
                  </span>
                )}
              </div>
              {/* Optional setup follows the primary action, so Start stays visible without scrolling. */}
              <details className="call-options" open={scheduled.current ? true : undefined}>
                <summary>{t('live.optionalSetup')}</summary>
                <label className="field">
                  <span className="field-label">{t('live.about')}</span>
                  {scheduled.current ? <textarea rows={6} maxLength={LIMITS.contextChars} value={context} onChange={e => setContext(e.target.value)} /> : <input
                    placeholder={profile ? t(`mode.${profile.mode}.contextHint`) : t('live.aboutNeedsProfile')}
                    maxLength={LIMITS.contextChars}
                    value={context}
                    onChange={(e) => setContext(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void start()}
                    disabled={!profileId}
                  />}
                </label>
              <label className="field" style={{ marginTop: 14 }}>
                <span className="field-label">{t('live.with')}</span>
                <input
                  list="counterpart-list"
                  placeholder={t('live.withPlaceholder')}
                  value={counterpart}
                  maxLength={120}
                  onChange={(e) => setCounterpart(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void start()}
                />
                <datalist id="counterpart-list">
                  {counterparts.map((c) => <option key={c} value={c} />)}
                </datalist>
                <span className="field-hint">
                  {counterpart.trim() && counterparts.some((c) => c.trim().toLowerCase() === counterpart.trim().toLowerCase())
                    ? t('live.withKnown')
                    : t('live.withNew')}
                </span>
              </label>

              {profileId && (
                <div className="field" style={{ marginTop: 18 }}>
                  <div className="row">
                    <span className="field-label" style={{ flex: 1 }}>{t('tier.engine')}</span>
                    {profile?.mode === 'interview' && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setJdOpen(true)}>
                        <Icon name="briefcase" size="sm" /> {t('live.addJd')}
                      </button>
                    )}
                  </div>
                  <TierPicker value={tier} onChange={changeTier} />
                  <span className="field-hint">{t('live.switchHint')}</span>
                </div>
              )}

                <label className="check-row"><input type="checkbox" checked={sessionOnly} onChange={e => setSessionOnly(e.target.checked)} />{t('intake.sessionOnly')}</label>
                <p className="tiny muted">{t('intake.sessionOnlyHint')}</p>
              </details>
              {!profile && <p className="small muted">{tx('live.transcriptOnly', { link: <button className="text-button" onClick={() => onNavigate('profiles')}>{t('live.editProfileLink')}</button> })}</p>}
              {needCredits && <div style={{ marginTop: 16 }}><NeedCredits state={account.state} /></div>}
              {error && (
                <div style={{ marginTop: 16 }}>
                  <Alert>
                    {error}
                    {/another device/i.test(error) && (
                      <div style={{ marginTop: 8 }}>
                        <button className="btn btn-sm" onClick={() => void start(true)}>
                          <Icon name="mic" size="sm" /> {t('live.useThisDevice')}
                        </button>
                      </div>
                    )}
                  </Alert>
                </div>
              )}
            </div>

            <Readiness
              profile={profile}
              visible={visible}
              onNavigate={onNavigate}
              micDeviceId={settings?.micDeviceId ?? ''}
              onMicChange={async (micDeviceId) => {
                try { setSettings(await window.clariprompt.settings.set({ micDeviceId })); } catch (e) { setError(cleanError(e)); }
              }}
              overlayKey={hotkey('overlay')}
            />
          </div>}
        </>
      )}

      {running && stoppedStreams.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Alert>
            <strong>{t('live.streamStopped', { sides: stoppedStreams.map((h) => sideName(h.source)).join(' · ') })}</strong>
            {[...new Set(stoppedStreams.map((h) => h.message).filter(Boolean))].map((m) => <div key={m}>{m}</div>)}
            <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
              {stoppedStreams.some((h) => /another device/i.test(h.message ?? '')) ? (
                <button className="btn btn-sm" disabled={reconnecting} onClick={() => void reconnect(true)}>
                  <Icon name="mic" size="sm" /> {t('live.useThisDevice')}
                </button>
              ) : (
                <button className="btn btn-sm" disabled={reconnecting} onClick={() => void reconnect()}>
                  {reconnecting ? <span className="spinner" style={{ width: 12, height: 12 }} /> : <Icon name="refresh" size="sm" />} {t('live.reconnect')}
                </button>
              )}
              {canPurchase() && stoppedStreams.some((h) => /credit|trial/i.test(h.message ?? '')) && (
                <button className="btn btn-sm" onClick={() => window.clariprompt.web.open('topup')}>{t('live.getCredits')}</button>
              )}
              <button className="btn btn-sm btn-danger-ghost" onClick={() => void stop()}>
                <Icon name="stop" size="sm" /> {t('live.stop')}
              </button>
            </div>
          </Alert>
        </div>
      )}
      {running && reconnectingStreams.length > 0 && stoppedStreams.length === 0 && (
        <div style={{ marginBottom: 16 }} role="status">
          <Alert kind="warn">{t('live.streamReconnecting', { sides: reconnectingStreams.map((h) => sideName(h.source)).join(' · ') })}</Alert>
        </div>
      )}
      {running && error && (
        <div style={{ marginBottom: 16 }}>
          <Alert>{error} <button type="button" className="text-button" onClick={() => setError('')}>{t('common.dismiss')}</button></Alert>
        </div>
      )}
      {hint && <div style={{ marginBottom: 16 }}><Alert kind="warn">{hint}</Alert></div>}
      {status === 'live' && meetingEnded && (
        <div style={{ marginBottom: 16 }} role="alert">
          <Alert kind="warn">
            {t('live.meetingEnded', { app: meetingEnded })}
            <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
              <button type="button" className="btn btn-sm btn-danger-ghost" onClick={() => void stop()}>
                <Icon name="stop" size="sm" /> {t('live.stop')}
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMeetingEnded('')}>{t('live.keepListening')}</button>
            </div>
          </Alert>
        </div>
      )}
      {running && echo.speakers && !echo.dismissed && (
        <div style={{ marginBottom: 16 }} role="status">
          <Alert kind="warn">
            <strong>{t('live.echo.title')}</strong> {t('live.echo.body')}
            <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={() => void window.clariprompt.live.echo('headphones').catch((e) => setError(cleanError(e)))}>
                <Icon name="check" size="sm" /> {t('live.echo.headphones')}
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void window.clariprompt.live.echo('ignore').catch((e) => setError(cleanError(e)))}>
                {t('live.echo.ignore')}
              </button>
            </div>
          </Alert>
        </div>
      )}
      {running && notice && (
        <div style={{ marginBottom: 16 }}>
          <Alert kind="warn">
            {notice}{' '}
            {canPurchase() && /credit/i.test(notice) && <button type="button" className="text-button" onClick={() => window.clariprompt.web.open('topup')}>{t('live.getCredits')}</button>}{' '}
            <button type="button" className="text-button" onClick={() => setNotice('')}>{t('common.dismiss')}</button>
          </Alert>
        </div>
      )}

      {running && !sessionOnly && window.clariprompt.workflow && <LiveIntelligence counterpart={counterpart} profileId={callProfile?.id ?? null} lines={lines} notes={notes} running={running} />}
      {callGrid}
      {running && (<div className="controlbar">
          <div className="cb-status">
            <span className="live-pill">
              <span className="live-dot" /> {t('common.live')} <span className="timer">{clock(elapsed)}</span>
            </span>
            <Meters levels={levels} streams={streams} />
            {startBalance !== null && creditsLeft(account.state) !== null && startBalance - (creditsLeft(account.state) ?? 0) >= 0.5 && (
              <span className="tiny muted cb-spent" title={t('credits.estimateHint')}>{t('live.spent', { n: shownCredits(startBalance - (creditsLeft(account.state) ?? 0)) })}</span>
            )}
          </div>
          <div className="cb-tools">
            {callProfile && <TierPicker value={tier} onChange={changeTier} compact />}
            {web ? (
              platform.floating && (
                <button className="btn btn-sm btn-icon" onClick={() => window.clariprompt.overlay.toggle().catch((e) => setError(cleanError(e)))} title={t('live.floatingTitle')} aria-label={t('live.floating')}>
                  <Icon name="layers" size="sm" />
                </button>
              )
            ) : (
              <>
                <button className="btn btn-sm btn-icon" onClick={() => window.clariprompt.overlay.toggle()} title={withKeys('live.overlayTitle', hotkey('overlay')) || t('live.floating')} aria-label={t('live.floating')}>
                  <Icon name="layers" size="sm" />
                </button>
                <button className={`btn btn-sm btn-icon ${pinned ? 'on' : ''}`} aria-pressed={pinned} aria-label={t('live.pinShort')} onClick={togglePin} title={pinned ? t('live.unpin') : t('live.pin')}>
                  <Icon name="pin" size="sm" />
                </button>
              </>
            )}
          </div>
          <div className="cb-actions">
            {callProfile && (
              <button className="btn btn-sm btn-primary" onClick={() => window.clariprompt.live.suggestNow()} title={web ? acceleratorKeys(hotkey('suggest')).join('+') || undefined : withKeys('live.suggestTitle', hotkey('suggest')) || t('live.suggest')}>
                <Icon name="sparkle" size="sm" /> {t('live.suggest')}
              </button>
            )}
            <button className="btn btn-sm btn-danger" onClick={() => void stop()} disabled={status === 'stopping'} title={web ? t('live.stopTitle') : acceleratorKeys(hotkey('toggle')).join('+')}>
              <Icon name="stop" size="sm" /> {status === 'stopping' ? t('live.stopping') : t('live.stop')}
            </button>
          </div>
        </div>)}

      {jdOpen && profile && <JobDescriptionDialog profile={profile} onClose={() => setJdOpen(false)} onDone={() => void reloadProfiles()} />}
    </div>
  );
}
