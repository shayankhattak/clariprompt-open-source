import { useEffect, useState } from 'react';
import { hasMultipleVoices } from '@clariprompt/shared/types';
import { t, useUiLanguage } from '../i18n';
import { who } from './who';
import { acceleratorKeys, type LiveNotes, type Source, type StreamHealth, type Suggestion, type Tier, type TranscriptLineView } from '@clariprompt/shared/types';
import { isWeb } from '../bridge';
import { mergeLine } from '../liveState';
import { NotesPanel } from './NotesPanel';
import { AskBar } from './AskBar';
import { AnswerFor, SuggestionCard, useCueMode } from './SuggestionCard';
import { Icon, Logo, prefs, TierPicker, useHotkeys, withKeys } from './ui';
import { initTheme } from './theme';

/** Compact always-on-top window for use during calls. Never takes focus away from the call app. */
export function Overlay() {
  useUiLanguage();
  const [running, setRunning] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const [lines, setLines] = useState<TranscriptLineView[]>([]);
  const [sugg, setSugg] = useState<Suggestion | null>(null);
  const [notes, setNotes] = useState<LiveNotes | null>(null);
  const [tier, setTier] = useState<Tier>('fast');
  const [tab, setTab] = useState<'answer' | 'notes'>('answer');
  const [focus, setFocus] = useState(false);
  const [scale, setScale] = useState(() => Number(prefs.get('ov.scale')) || 1);
  const [opacity, setOpacity] = useState(() => Number(prefs.get('ov.opacity')) || 1);
  const [cues, setCues] = useCueMode();
  const hotkeys = useHotkeys();
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [askError, setAskError] = useState('');
  const [streams, setStreams] = useState<Partial<Record<Source, StreamHealth>>>({});
  const web = isWeb(); // browser app: a floating window with no opacity, camera strip or global shortcuts
  // Desktop: point out the under-camera style once, since it is otherwise only an icon here and a setting.
  const [cameraTip, setCameraTip] = useState(() => !web && prefs.get('ov.cameraTip') !== '1');
  const hideCameraTip = () => {
    prefs.set('ov.cameraTip', '1');
    setCameraTip(false);
  };

  const changeScale = (d: number) => {
    const next = Math.min(1.6, Math.max(0.8, Math.round((scale + d) * 10) / 10));
    setScale(next);
    prefs.set('ov.scale', String(next));
  };
  const cycleOpacity = () => {
    const steps = [1, 0.9, 0.8, 0.7];
    const next = steps[(steps.indexOf(opacity) + 1) % steps.length];
    setOpacity(next);
    prefs.set('ov.opacity', String(next));
    void window.clariprompt.overlay.setOpacity(next);
  };

  useEffect(() => {
    void window.clariprompt.overlay.setOpacity(opacity);
    initTheme(); // follows the main window's light or dark choice
  }, []);

  useEffect(() => {
    const load = () =>
      window.clariprompt.live.snapshot().then((s) => {
        setRunning(s.running);
        setHasProfile(s.hasProfile);
        setLines(s.lines);
        setSugg(s.suggestion);
        setNotes(s.notes);
        setTier(s.tier);
        setTranslations(s.translations ?? {});
        setStreams(Object.fromEntries((s.streams ?? []).map((h) => [h.source, h])));
      });
    void load();
    const offs = [
      window.clariprompt.live.onState((r) => {
        setRunning(r);
        setStreams({});
        if (r) {
          setLines([]);
          setSugg(null);
          setNotes(null);
          setTranslations({});
          setAskError(''); // an error from the last call doesn't belong to this one
          setTab('answer');
          void load();
        }
      }),
      window.clariprompt.live.onUpdate((u) => setLines((prev) => mergeLine(prev, u, 4))),
      window.clariprompt.live.onSuggestion((s) =>
        setSugg((cur) => {
          if (s.superseded && !s.text.trim()) return cur?.id === s.id ? null : cur; // cancelled before it said anything
          return !cur || s.id >= cur.id ? s : cur;
        }),
      ),
      window.clariprompt.live.onStream((h) => setStreams((prev) => ({ ...prev, [h.source]: h }))),
      window.clariprompt.live.onNotes(setNotes),
      window.clariprompt.live.onTier(setTier),
      window.clariprompt.live.onTranslation((t) => setTranslations((prev) => ({ ...prev, [t.id]: t.text }))),
      window.clariprompt.live.onError((m) => setAskError(m)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  return (
    <div className={`ov ${focus ? 'is-focused' : ''}`} style={{ ['--ov-scale' as string]: scale }}>
      <div className="ov-head">
        <Logo />
        <span className="ov-title">ClariPrompt</span>
        {running ? (
          <span className="live-pill" style={{ height: 22, padding: '0 8px', fontSize: 11 }}>
            <span className="live-dot" style={{ width: 6, height: 6 }} /> {t('common.live')}
          </span>
        ) : (
          <span className="tiny muted">{t('ov.notListening')}</span>
        )}
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost btn-icon" aria-label={t('live.hide')} title={web ? t('common.close') : withKeys('ov.hide', hotkeys.overlay)} onClick={() => window.clariprompt.overlay.hide()}>
          <Icon name="x" size="sm" />
        </button>
      </div>

      {hasProfile && (
        <div className="ov-tabs">
          <button className={`ov-tab ${tab === 'answer' ? 'on' : ''}`} onClick={() => setTab('answer')}>{t('ov.answer')}</button>
          <button className={`ov-tab ${tab === 'notes' ? 'on' : ''}`} onClick={() => setTab('notes')}>
            {notes?.myActions.length ? t('ov.notesN', { count: notes.myActions.length }) : t('ov.notes')}
          </button>
          <span className="spacer" />
          <TierPicker
            compact
            value={tier}
            onChange={(t) => {
              setTier(t);
              void window.clariprompt.live.setTier(t);
            }}
          />
        </div>
      )}

      {hasProfile && tab === 'answer' && <AnswerFor s={sugg} latest={[...lines].reverse().find((l) => l.source === 'them' && l.final)?.text} />}
      <div className="ov-body">
        {!hasProfile ? (
          <p className="small muted">{t('ov.transcriptOnly')}</p>
        ) : tab === 'answer' ? (
          sugg ? (
            <SuggestionCard s={sugg} cues={cues} />
          ) : (
            <p className="small muted">{withKeys('ov.answerEmpty', hotkeys.suggest) || t('live.answerEmptyNoKey')}</p>
          )
        ) : notes ? (
          <NotesPanel notes={notes} compact />
        ) : (
          <p className="small muted">{t('live.notesSoon')}</p>
        )}
      </div>

      {running && Object.values(streams).some((h) => h && h.state !== 'live') && (
        <p className="tiny ov-error" role="status">
          {Object.values(streams).some((h) => h?.state === 'stopped') ? t('ov.streamStopped') : t('ov.streamReconnecting')}{' '}
          <button className="text-button" onClick={() => window.clariprompt.window.showMain()}>{t('ov.openMain')}</button>
        </p>
      )}
      {cameraTip && hasProfile && (
        <p className="tiny ov-tip" role="note">
          <Icon name="camera" size="sm" /> <span>{t('ov.cameraTip')}</span>
          <button className="text-button" onClick={hideCameraTip}>{t('common.gotIt')}</button>
        </p>
      )}
      {hasProfile && running && tab === 'answer' && <div className="ov-ask"><AskBar compact collapsible onError={setAskError} /></div>}
      {askError && running && (
        <p className="tiny ov-error" role="alert">
          {askError} <button className="text-button" onClick={() => setAskError('')}>{t('common.ok')}</button>
        </p>
      )}

      {lines.length > 0 && (
        <div className="ov-lines" tabIndex={0} role="region" aria-label={t('live.transcript')}>
          {lines.map((l) => (
            <div key={l.id} className={`line ${l.source} ${l.final ? '' : 'interim'}`}>
              <span className="who">{who(l, hasMultipleVoices(lines))}</span>
              <span className="text">
                {l.text}
                {translations[l.id] && <span className="translation">{translations[l.id]}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="ov-foot">
        {hasProfile && running && (
          <button className="btn btn-sm btn-primary" onClick={() => window.clariprompt.live.suggestNow()} title={acceleratorKeys(hotkeys.suggest).join('+') || undefined}>
            <Icon name="sparkle" size="sm" /> {t('live.suggest')}
          </button>
        )}
        {running && (
          <button className="btn btn-sm btn-danger" onClick={() => window.clariprompt.live.requestStop()} title={web ? t('live.stopTitle') : acceleratorKeys(hotkeys.toggle).join('+') || undefined}>
            <Icon name="stop" size="sm" /> {t('live.stop')}
          </button>
        )}
        <span className="spacer" />
        {hasProfile && (
          <button className="btn btn-sm btn-ghost" aria-label={t('ov.cuesTitle')} title={t('ov.cuesTitle')} onClick={() => setCues(!cues)}>
            <Icon name={cues ? 'text' : 'list'} size="sm" /> {cues ? t('live.full') : t('live.cues')}
          </button>
        )}
        {!web && <button className="btn btn-sm btn-ghost btn-icon" title={t('ov.camera')} aria-label={t('ov.camera')} onClick={() => { hideCameraTip(); void window.clariprompt.overlay.setStyle('camera'); }}><Icon name="camera" size="sm" /></button>}
        {/* Window controls stay one click away, so Answer now and Stop always fit on one row. */}
        <details className="ov-more" onKeyDown={(e) => { if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus(); } }}>
          <summary className="btn btn-sm btn-ghost btn-icon" aria-label={t('ov.more')} title={t('ov.more')}><Icon name="sliders" size="sm" /></summary>
          <div className="ov-more-menu">
            <button className={`btn btn-sm btn-ghost btn-icon ${focus ? 'on' : ''}`} title={t('workspace.focus')} aria-label={t('workspace.focus')} aria-pressed={focus} onClick={() => { setFocus(!focus); setTab('answer'); }}><Icon name="panel" size="sm" /></button>
            <button className="btn btn-sm btn-ghost btn-icon" aria-label={t('ov.smaller')} title={t('ov.smaller')} onClick={() => changeScale(-0.1)}><Icon name="minus" size="sm" /></button>
            <button className="btn btn-sm btn-ghost btn-icon" aria-label={t('ov.bigger')} title={t('ov.bigger')} onClick={() => changeScale(0.1)}><Icon name="plus" size="sm" /></button>
            {!web && (
              <>
                <button className="btn btn-sm btn-ghost btn-icon" aria-label={t('ov.opacity', { pct: Math.round(opacity * 100) })} title={t('ov.opacity', { pct: Math.round(opacity * 100) })} onClick={cycleOpacity}><Icon name="contrast" size="sm" /></button>
              </>
            )}
            <button className="btn btn-sm btn-ghost btn-icon" aria-label={web ? t('ov.backTab') : t('ov.openMain')} title={web ? t('ov.backTab') : t('ov.openMain')} onClick={() => window.clariprompt.window.showMain()}><Icon name="maximize" size="sm" /></button>
          </div>
        </details>
      </div>
    </div>
  );
}
