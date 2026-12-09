import { useEffect, useRef, useState } from 'react';
import type { Source } from '@clariprompt/shared/types';
import { DualCapture } from '../capture';
import { isWeb } from '../bridge';
import { cleanError } from '../liveState';
import { t } from '../i18n';
import { Alert, Icon, levelPct, markSetup } from './ui';

/** The computer's microphones; labels appear once the user has allowed the microphone. */
export function useMicrophones(): { devices: MediaDeviceInfo[]; reload: () => void } {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const reload = () => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')))
      .catch(() => setDevices([]));
  };
  useEffect(() => {
    reload();
    navigator.mediaDevices?.addEventListener?.('devicechange', reload);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', reload);
  }, []);
  return { devices, reload };
}

/** Pick the microphone ClariPrompt listens to ('' = the computer's default). */
export function MicPicker({ value, onChange, devices }: { value: string; onChange: (id: string) => void; devices: MediaDeviceInfo[] }) {
  const missing = !!value && devices.length > 0 && !devices.some((d) => d.deviceId === value);
  return (
    <label className="field">
      <span className="field-label">{t('audio.mic')}</span>
      <select value={missing ? '' : value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('audio.micDefault')}</option>
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || t('audio.micN', { n: i + 1 })}</option>
        ))}
      </select>
      <span className="field-hint">{missing ? t('audio.micMissing') : t('audio.micHint')}</span>
    </label>
  );
}

const TEST_SECONDS = 8;
const HEARD = 0.01;

/**
 * A short check before a call: meters for the microphone and (desktop) the computer's sound, nothing sent
 * anywhere. Catches the usual problems (wrong microphone, muted, silent call audio) before they cost a call.
 */
export function AudioTest({ micDeviceId, onDone }: { micDeviceId: string; onDone?: () => void }) {
  const web = isWeb();
  // Desktop hears the computer's sound directly. The browser asks which tab to share, so testing the call side
  // there is a choice: it also teaches the "Also share tab audio" step a real call needs.
  const [callSide, setCallSide] = useState(!web);
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState(0);
  const [levels, setLevels] = useState<Record<Source, number>>({ me: 0, them: 0 });
  const [heard, setHeard] = useState<Record<Source, boolean> | null>(null);
  const [error, setError] = useState('');
  const cap = useRef<DualCapture | null>(null);
  const peak = useRef<Record<Source, number>>({ me: 0, them: 0 });
  const latest = useRef<Record<Source, number>>({ me: 0, them: 0 });

  useEffect(() => () => void cap.current?.stop(), []);

  async function run(withCall: boolean) {
    setCallSide(withCall);
    setError('');
    setHeard(null);
    peak.current = { me: 0, them: 0 };
    const c = new DualCapture(
      (chunk) => {
        latest.current[chunk.source] = chunk.rms;
        peak.current[chunk.source] = Math.max(peak.current[chunk.source], chunk.rms);
      },
      { micOnly: !withCall, picker: web && withCall, micDeviceId },
    );
    cap.current = c;
    try {
      await c.start();
    } catch (e) {
      cap.current = null;
      setError(cleanError(e));
      return;
    }
    setRunning(true);
    const started = Date.now();
    const timer = setInterval(() => {
      setLevels({ ...latest.current });
      const s = TEST_SECONDS - Math.floor((Date.now() - started) / 1000);
      setLeft(s);
      if (s <= 0) {
        clearInterval(timer);
        void c.stop();
        cap.current = null;
        setRunning(false);
        setLevels({ me: 0, them: 0 });
        setHeard({ me: peak.current.me > HEARD, them: !withCall || peak.current.them > HEARD });
        // The setup step completes only when every required source was heard. Desktop always requires call audio;
        // the browser can complete a microphone-only check because tab audio is chosen per call.
        if (peak.current.me > HEARD && (withCall ? peak.current.them > HEARD : web)) markSetup('audio');
        onDone?.();
      }
    }, 100);
  }

  const sides: Source[] = callSide ? ['me', 'them'] : ['me'];
  return (
    <div className="audio-test">
      {running ? (
        <>
          <p className="small text-2">{!callSide ? t('audio.testSpeak', { n: left }) : web ? t('audio.testSpeakPlayWeb', { n: left }) : t('audio.testSpeakPlay', { n: left })}</p>
          {sides.map((s) => (
            <div key={s} className="meter-group" style={{ marginTop: 6 }}>
              <span style={{ color: `var(--${s})`, minWidth: 80 }}>{s === 'me' ? t('live.yourMic') : t('live.callAudio')}</span>
              <span className="meter" style={{ flex: 1 }}>
                <i style={{ width: `${levelPct(levels[s])}%`, background: `var(--${s})` }} />
              </span>
            </div>
          ))}
        </>
      ) : (
        web ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => void run(false)}>
              <Icon name="mic" size="sm" /> {t('audio.testMic')}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void run(true)}>
              <Icon name="volume" size="sm" /> {t('audio.testBoth')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => void run(true)}>
            <Icon name="volume" size="sm" /> {t('audio.test')}
          </button>
        )
      )}
      {heard && (
        <div style={{ marginTop: 10 }}>
          {heard.me && heard.them ? (
            <Alert kind="success">{t('audio.testOk')}</Alert>
          ) : (
            <Alert kind="warn">
              {!heard.me && <div>{t('audio.testNoMic')}</div>}
              {!heard.them && <div>{web ? t('audio.testNoCallWeb') : t('audio.testNoCall')}</div>}
            </Alert>
          )}
        </div>
      )}
      {error && <div style={{ marginTop: 10 }}><Alert>{error}</Alert></div>}
    </div>
  );
}
