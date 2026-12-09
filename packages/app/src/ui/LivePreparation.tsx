import { useCallback, useEffect, useState } from 'react';
import { canPurchase, isWeb, type Health } from '../bridge';
import type { Profile } from '@clariprompt/shared/types';
import { t } from '../i18n';
import { tx } from '../i18n/rich';
import type { Navigate } from './App';
import { callTimeEstimate, creditsLeft, shownCredits, useAccount } from './account';
import { Icon, Keys, markSetup, useSetupStep, type IconName } from './ui';
import { AudioTest, MicPicker, useMicrophones } from './AudioCheck';

/** First-run guide: three steps that tick themselves off, the next one with its action. */
export function SetupChecklist({ profiles, hasCalls, onNavigate, sampleOpen, onSample }: {
  profiles: Profile[];
  hasCalls: boolean | null;
  onNavigate: Navigate;
  sampleOpen: boolean;
  onSample: () => void;
}) {
  const audioDone = useSetupStep('audio');

  const reveal = (id: string, focus: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    (el?.matches(focus) ? el : el?.querySelector<HTMLElement>(focus))?.focus({ preventScroll: true });
  };
  const steps = [
    {
      id: 'profile',
      done: profiles.some((p) => p.brain.trim() || p.unorganized),
      title: t('setup.profileTitle'),
      desc: t('setup.profileDesc'),
      action: profiles.length ? t('nav.profiles') : t('onboarding.create'),
      run: () => onNavigate('profiles'),
    },
    { id: 'audio', done: audioDone, title: t('setup.audioTitle'), desc: t('setup.audioDesc'), action: t('onboarding.testAudio'), run: () => reveal('ready-audio', 'button:not(:disabled)') },
    { id: 'call', done: hasCalls === true, title: t('setup.callTitle'), desc: t('setup.callDesc'), action: t('setup.callAction'), run: () => reveal('live-start', 'button') },
  ];
  const current = steps.findIndex((s) => !s.done);
  const done = steps.filter((s) => s.done).length;

  return (
    <section className="card" style={{ marginBottom: 20 }} aria-labelledby="setup-title">
      <div className="setup-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="setup-title">{t('setup.title')}</h2>
          <p className="small muted">{t('setup.progress', { done, total: steps.length })}</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => markSetup('dismissed')}>{t('common.dismiss')}</button>
      </div>
      <ol className="setup-steps">
        {steps.map((s, i) => (
          <li key={s.id} className={`setup-step ${s.done ? 'done' : ''} ${i === current ? 'current' : ''}`} aria-current={i === current ? 'step' : undefined}>
            <span className="ss-mark" aria-hidden="true">{s.done ? <Icon name="check" size="sm" /> : i + 1}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="ss-title">{s.title}</span>
              <span className="visually-hidden"> ({s.done ? t('setup.done') : t('setup.todo')})</span>
              <span className="ss-desc" style={{ display: 'block' }}>{s.desc}</span>
            </span>
            {i === current && <button className="btn btn-primary btn-sm" onClick={s.run}>{s.action}</button>}
          </li>
        ))}
      </ol>
      <div className="row wrap" style={{ gap: 12, marginTop: 12 }}>
        <span className="small muted">{tx('setup.practice', { link: <button className="text-button" onClick={() => onNavigate('practice')}>{t('setup.practiceLink')}</button> })}</span>
        <span className="spacer" />
        <button className="btn btn-sm" aria-expanded={sampleOpen} aria-controls="sample-call" onClick={onSample}>
          <Icon name="play" size="sm" /> {t('onboarding.sample')}
        </button>
      </div>
    </section>
  );
}

type Level = 'ok' | 'warn' | 'bad';

/** Pre-call checklist. Items that aren't green link to the fix. */
export function Readiness({
  profile,
  visible,
  onNavigate,
  micDeviceId,
  onMicChange,
  overlayKey,
}: {
  profile?: Profile;
  visible: boolean;
  onNavigate: Navigate;
  micDeviceId: string;
  onMicChange: (id: string) => void;
  overlayKey: string;
}) {
  const { state } = useAccount();
  const [health, setHealth] = useState<Health | null>(null);
  const [mic, setMic] = useState<'checking' | 'found' | 'missing' | 'unavailable'>('checking');
  const microphones = useMicrophones();

  const check = useCallback(async () => {
    setMic('checking');
    try { setHealth(await window.clariprompt.health.check()); } catch { setHealth(null); }
    try {
      const devices = await Promise.race([
        navigator.mediaDevices.enumerateDevices(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Device check timed out')), 4000)),
      ]);
      setMic(devices.some((d) => d.kind === 'audioinput') ? 'found' : 'missing');
    } catch {
      setMic('unavailable');
    }
  }, []);

  useEffect(() => {
    if (visible) void check();
  }, [visible, check]);

  const left = creditsLeft(state);
  const noPlan = !!state.account && !state.account.plan;
  const audioTested = useSetupStep('audio');
  const showAudioTest = () => {
    const el = document.getElementById('ready-audio');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('.audio-test button:not(:disabled)')?.focus({ preventScroll: true });
  };
  const all: { icon: IconName; title: string; desc: string; level: Level; fix?: () => void }[] = [
    // Same rule as the setup checklist, so the two never disagree about whether audio was checked.
    { icon: 'volume', title: t('ready.audio'), level: audioTested ? 'ok' : 'warn', desc: audioTested ? t('ready.audioTested') : t('ready.audioUntested'), fix: showAudioTest },
    {
      icon: 'coins',
      title: t('ready.credits'),
      // A new account has no plan yet: that's a next step, not an error.
      level: left === null || (left <= 0 && noPlan) ? 'warn' : left <= 0 ? 'bad' : left < 20 ? 'warn' : 'ok',
      desc: left === null ? t('ready.creditsUnknown') : left <= 0 ? (noPlan ? t('ready.creditsNoPlan') : t('ready.creditsOut')) : `${t('ready.creditsLeft', { n: shownCredits(left) })} · ${callTimeEstimate(left)}`,
      fix: canPurchase() ? () => window.clariprompt.web.open(noPlan ? 'plans' : 'topup') : undefined,
    },
    {
      icon: 'mic',
      title: t('ready.mic'),
      level: mic === 'found' ? 'ok' : mic === 'missing' ? 'bad' : 'warn',
      desc: mic === 'checking' ? t('ready.micChecking') : mic === 'found' ? t('ready.micFound') : mic === 'missing' ? t('ready.micMissing') : t('ready.micUnknown'),
    },
    {
      icon: 'folder',
      title: t('ready.kb'),
      // Notes count in calls before they are organized, but organizing gives better answers: still worth a nudge.
      level: profile?.brain.trim() && !profile.unorganized ? 'ok' : 'warn',
      desc: !profile ? t('ready.kbNone') : profile.unorganized ? t('ready.kbNotes', { name: profile.name }) : profile.brain.trim() ? t('ready.kbReady', { name: profile.name }) : t('ready.kbEmpty'),
      fix: () => onNavigate('profiles'),
    },
    isWeb()
      ? {
          icon: 'eyeOff',
          title: t('ready.share'),
          level: 'ok',
          desc: t('ready.shareWeb'),
          fix: () => onNavigate('settings', 'calls'),
        }
      : {
          icon: 'eyeOff',
          title: t('ready.share'),
          // Either choice is fine: keeping notes out of shares is a preference, never a readiness problem.
          level: 'ok',
          desc: !health ? t('ready.shareUnknown') : health.hideFromShare ? t('ready.shareOn') : t('ready.shareOff'),
          fix: () => onNavigate('settings', 'calls'),
        },
  ];
  // Only what needs attention; when everything checks out, one line says so.
  const attention = all.filter((it) => it.level !== 'ok');
  const items = attention.length ? attention : [{ icon: 'check' as IconName, title: t('ready.allSet'), desc: t('ready.allSetDesc'), level: 'ok' as Level }];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 8 }}>
        <h2 style={{ flex: 1 }}>{t('ready.title')}</h2>
        <button className="btn btn-ghost btn-sm btn-icon" aria-label={t('ready.checkAgainAria')} title={t('ready.checkAgain')} onClick={() => void check()}>
          <Icon name="refresh" size="sm" />
        </button>
      </div>
      <div className="checklist">
        {items.map((it) => (
          <button key={it.title} className={`check-item ${it.level}`} onClick={() => (it.level !== 'ok' && it.fix ? it.fix() : void check())}>
            <span className="ci-icon">
              <Icon name={it.level === 'ok' ? 'check' : it.icon} size="sm" />
            </span>
            <span style={{ minWidth: 0 }}>
              <div className="ci-title">{it.title}</div>
              <div className="ci-desc">{it.desc}</div>
            </span>
          </button>
        ))}
      </div>
      <div className="ready-audio" id="ready-audio" style={{ marginTop: 14 }}>
        <MicPicker value={micDeviceId} onChange={onMicChange} devices={microphones.devices} />
        <div style={{ marginTop: 8 }}>
          <AudioTest micDeviceId={micDeviceId} onDone={microphones.reload} />
        </div>
      </div>
      <div className="tips">
        <div className="tip">
          <Icon name="volume" size="sm" className="muted" /> {t('ready.tipHeadphones')}
        </div>
        {isWeb() ? (
          <div className="tip">
            <Icon name="layers" size="sm" className="muted" /> {t('ready.tipFloating')}
          </div>
        ) : overlayKey ? (
          <div className="tip">
            <Icon name="keyboard" size="sm" className="muted" />{' '}
            {tx('ready.tipOverlay', { keys: <Keys accelerator={overlayKey} /> })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
