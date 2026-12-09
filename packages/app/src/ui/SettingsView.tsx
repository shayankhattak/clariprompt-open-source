import { SectionIntro } from './ScreenKit';
import { useEffect, useState } from 'react';
import { acceleratorFromKey, DEFAULT_HOTKEYS, HOTKEY_ACTIONS, type AppSettings, type AutoSuggest, type HotkeyAction, type HotkeyStatus } from '@clariprompt/shared/types';
import { CALL_LANGUAGES, MULTI_COVERS, TRANSLATE_LANGUAGES, UI_LANGUAGES, type CallLanguage, type TranslateLanguage } from '@clariprompt/shared/languages';
import { applyUiLanguageSetting, baseLanguageName, formatDate, languageName, systemUiLanguage, t, tn, uiLanguage, type MessageKey } from '../i18n';
import { tx } from '../i18n/rich';
import { canPurchase, here, isLocal, isWeb } from '../bridge';
import { LocalProjectSection, ProvidersSection } from './ProvidersSection';
import { callTimeEstimate, creditsLeft, shownCredits, useAccount } from './account';
import { cleanError } from '../liveState';
import { visibleTabs } from './navigation';
import { setThemePref, themePref, type ThemePref } from './theme';
import { Alert, confirmLeave, Icon, initials, Keys, PageHead, Segmented, setHotkeysShown, SwitchRow, TierPicker, withKeys, type IconName, askConfirm } from './ui';
import { VoiceStyleEditor } from './VoiceStyleEditor';
import { IntegrationsSettings } from './IntegrationsSettings';
import { FeedbackSection } from './FeedbackSection';
import { UpdatesSection } from './UpdatesSection';
import { MicPicker, useMicrophones } from './AudioCheck';

export type SettingsSection = 'account' | 'answers' | 'calls' | 'language' | 'integrations' | 'shortcuts' | 'data' | 'about' | 'feedback' | 'updates';

const SECTIONS: { id: SettingsSection; icon: IconName }[] = [
  { id: 'account', icon: 'user' },
  { id: 'answers', icon: 'sparkle' },
  { id: 'calls', icon: 'mic' },
  { id: 'language', icon: 'languages' },
  { id: 'integrations', icon: 'link' },
  { id: 'shortcuts', icon: 'keyboard' },
  { id: 'data', icon: 'folder' },
  { id: 'about', icon: 'shield' },
  { id: 'feedback', icon: 'chat' },
  { id: 'updates', icon: 'refresh' },
];

export function SettingsView({ section, onSection, running = false }: { section: SettingsSection; onSection: (s: SettingsSection) => void; running?: boolean }) {
  const [s, setS] = useState<AppSettings | null>(null);
  const [error, setError] = useState('');
  const load = () => window.clariprompt.settings.get().then(setS).catch((e) => setError(cleanError(e)));

  useEffect(() => {
    void load();
  }, []);

  const update = async (patch: Partial<AppSettings>) => {
    try {
      setError('');
      const next = await window.clariprompt.settings.set(patch);
      setS(next);
      setHotkeysShown(next.hotkeys);
    } catch (e) {
      setError(cleanError(e));
    }
  };

  return (
    <div className="page settings-page" data-screen="settings">
      <PageHead icon="sliders" title={t('settings.title')} />
      {error && <Alert>{error} <button className="text-button" onClick={() => { setError(''); void load(); }}>{t('common.tryAgain')}</button></Alert>}
      <div className="settings-grid" data-settings={section}>
        <nav className="settings-nav" aria-label={t('settings.navAria')}>
          {SECTIONS.filter(x => x.id !== 'updates' || !!window.clariprompt.updates).map((x) => (
            <button key={x.id} data-section={x.id} aria-current={section === x.id ? 'page' : undefined} className={`nav-item ${section === x.id ? 'active' : ''}`} onClick={() => { if (section !== x.id && confirmLeave()) onSection(x.id); }}>
              <Icon name={x.icon} /> {isLocal() && x.id === 'account' ? 'AI providers' : t(`settings.nav.${x.id}`)}
            </button>
          ))}
        </nav>
        <div className={`settings-content settings-${section}`} style={{ minWidth: 0 }}>
          <SectionIntro icon={SECTIONS.find(x => x.id === section)!.icon} title={isLocal() && section === 'account' ? 'AI providers' : t(`settings.nav.${section}`)} art={({ account: 'profiles', answers: 'auth', calls: 'auth', language: 'language', integrations: 'connections', shortcuts: 'settings', data: 'data', about: 'privacy', feedback: 'connections', updates: 'settings' } as const)[section]} />
          {section === 'account' && (isLocal() ? <ProvidersSection /> : <AccountSection />)}
          {section === 'answers' && s && <AnswersSection s={s} update={update} setS={setS} />}
          {section === 'calls' && s && <CallsSection s={s} update={update} setS={setS} />}
          {section === 'language' && s && <LanguageSection s={s} update={update} setS={setS} />}
          {section === 'integrations' && <IntegrationsSettings />}
          {section === 'shortcuts' && s && <HotkeysSection s={s} update={update} />}
          {section === 'data' && s && <DataSection s={s} update={update} setS={setS} />}
          {section === 'about' && (isLocal() ? <LocalProjectSection /> : <AboutSection />)}
          {section === 'feedback' && (isLocal() ? <LocalProjectSection feedback /> : <FeedbackSection />)}
          {section === 'updates' && <UpdatesSection running={running} />}
        </div>
      </div>
    </div>
  );
}

type SectionProps = { s: AppSettings; update: (p: Partial<AppSettings>) => Promise<void>; setS: (s: AppSettings) => void };

function AccountSection() {
  const { state, refresh, set } = useAccount();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const a = state.account;
  const c = a?.credits;
  const left = creditsLeft(state);

  async function signOut() {
    setError('');
    setBusy(true);
    try {
      set(await window.clariprompt.account.signOut());
    } catch (e) {
      setError(cleanError(e));
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="row wrap account-identity" style={{ gap: 14 }}>
          <span className="avatar" style={{ width: 44, height: 44, fontSize: 17 }}>{initials(a?.email ?? '?')}</span>
          <div className="account-identity-text">
            <h3 title={a?.email}>{a?.email ?? t('acct.signedIn')}</h3>
            <div className="small muted">{state.offline ? t('acct.offline') : t('acct.signedInWhere', { where: here() })}</div>
          </div>
          <button className="btn btn-sm btn-ghost btn-icon" onClick={() => void refresh()} title={t('acct.refresh')} aria-label={t('acct.refresh')}>
            <Icon name="refresh" size="sm" />
          </button>
          <button className="btn btn-sm" onClick={() => void signOut()} disabled={busy}>
            <Icon name="logout" size="sm" /> {t('acct.signOut')}
          </button>
        </div>
        {error && <div style={{ marginTop: 12 }}><Alert>{error}</Alert></div>}
      </div>

      <div className="card">
        <div className="card-head">
          <h3 style={{ flex: 1 }}>{t('acct.planCredits')}</h3>
          {a?.plan ? <span className="badge brand">{a.plan}</span> : <span className="badge warn">{t('acct.noPlan')}</span>}
        </div>
        <div className="plan-card">
          <div className="stat">
            <span className="stat-num">{left===null ? '—' : shownCredits(left)}</span>
            <span className="stat-label">{t('acct.creditsLeft')}</span>
            {left !== null && left > 0 && <span className="tiny muted" title={t('credits.estimateHint')}>{callTimeEstimate(left)}</span>}
          </div>
          <div style={{ flex: 1 }}>
            {c && c.includedTotal > 0 && (
              <>
                <div className="row small" style={{ marginBottom: 6 }}>
                  <span className="text-2">{t('acct.monthly')}</span>
                  <span className="spacer" />
                  <span className="muted">{Math.floor(c.included)} / {c.includedTotal}</span>
                </div>
                <div className="bar">
                  <i style={{ width: `${Math.min(100, (c.included / c.includedTotal) * 100)}%` }} />
                </div>
              </>
            )}
            <div className="row small muted" style={{ marginTop: 8 }}>
              {c?.resetsAt && <span>{t('acct.resets', { date: formatDate(c.resetsAt, { day: 'numeric', month: 'long' }) })}</span>}
              {c && c.purchased > 0 && <span>{t('acct.topups', { n: Math.floor(c.purchased) })}</span>}
            </div>
          </div>
        </div>
        <p className="small muted" style={{ margin: '12px 0 14px' }}>
          {t('acct.explainer')}
        </p>
        {canPurchase() && <div className="row wrap">
          <button className="btn btn-primary" onClick={() => window.clariprompt.web.open(a?.plan ? 'topup' : 'plans')}>
            <Icon name={a?.plan ? 'plus' : 'star'} size="sm" /> {a?.trial ? t('sidebar.startPaid') : a?.plan ? t('acct.buyMore') : t('sidebar.choosePlan')}
          </button>
          {/* Only a card subscription has anything to manage; Bitcoin plans are prepaid and never renew. */}
          {a?.subscription && a.subscription.provider !== 'bitcoin' && <button className="btn" onClick={() => window.clariprompt.web.open('manage')}>
            <Icon name="external" size="sm" /> {t('acct.manage')}
          </button>}
          {/* Without a plan the primary button already opens the plans page. */}
          {a?.plan && <button className="btn btn-ghost" onClick={() => window.clariprompt.web.open('plans')}>{t('acct.seePlans')}</button>}
        </div>}
      </div>
    </div>
  );
}

function AnswersSection({ s, update, setS }: SectionProps) {
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('tier.engine')}</h3>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>{t('ans.engineSub')}</p>
        <TierPicker value={s.tier} onChange={async (tier) => setS(await window.clariprompt.live.setTier(tier))} />
      </div>

      <div className="card">
        <h3>{t('ans.depth')}</h3>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>{t('ans.depthSub')}</p>
        <div className="tiers">
          {(
            [
              ['thorough', 'star', 'ans.thorough', 'ans.thoroughHint'],
              ['balanced', 'sparkle', 'ans.balanced', 'ans.balancedHint'],
            ] as const
          ).map(([id, icon, titleKey, hintKey]) => (
            <button key={id} className={`tier ${s.proDepth === id ? 'on' : ''}`} aria-pressed={s.proDepth === id} onClick={() => update({ proDepth: id })}>
              <span className="tier-icon">
                <Icon name={icon} />
              </span>
              <span>
                <span className="tier-name">{t(titleKey)}</span>
                <span className="tier-hint">{t(hintKey)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>{t('ans.sound')}</h3>
        <div className="tiers" style={{ marginTop: 14 }}>
          {(
            [
              ['simple', 'chat', 'ans.simple', 'ans.simpleHint'],
              ['professional', 'briefcase', 'ans.professional', 'ans.professionalHint'],
            ] as const
          ).map(([id, icon, titleKey, hintKey]) => [id, icon, t(titleKey), t(hintKey)] as const).map(([id, icon, title, hint]) => (
            <button key={id} className={`tier ${s.answerStyle === id ? 'on' : ''}`} onClick={() => update({ answerStyle: id })}>
              <span className="tier-icon">
                <Icon name={icon} />
              </span>
              <span>
                <span className="tier-name">{title}</span>
                <span className="tier-hint">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        <VoiceStyleEditor value={s.voiceProfile} save={async voiceProfile => { setS(await window.clariprompt.settings.set({ voiceProfile })); }} />
      </div>

      <div className="card">
        <SwitchRow
          title={t('ans.web')}
          desc={t('ans.webDesc')}
          checked={s.webSearch}
          onChange={(webSearch) => update({ webSearch })}
        />
      </div>
    </div>
  );
}

function CallsSection({ s, update, setS }: SectionProps) {
  if (isWeb()) return <WebCallsSection s={s} update={update} setS={setS} />;
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('calls.overlay')}</h3>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>{t('calls.overlaySub')}</p>
        <div className="tiers">
          {(
            [
              ['camera', 'camera', 'calls.camera', 'calls.cameraHint'],
              ['panel', 'panel', 'calls.panel', 'calls.panelHint'],
            ] as const
          ).map(([id, icon, titleKey, hintKey]) => [id, icon, t(titleKey), t(hintKey)] as const).map(([id, icon, title, hint]) => (
            <button key={id} className={`tier ${s.overlayStyle === id ? 'on' : ''}`} onClick={async () => setS(await window.clariprompt.overlay.setStyle(id))}>
              <span className="tier-icon">
                <Icon name={icon} />
              </span>
              <span>
                <span className="tier-name">{title}</span>
                <span className="tier-hint">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 14 }}>
          <SwitchRow title={t('calls.showOverlay')} desc={withKeys('calls.showOverlayDesc', s.hotkeys.overlay) || undefined} checked={s.overlay} onChange={(overlay) => update({ overlay })} />
        </div>
      </div>

      <div className="card">
        <SwitchRow
          title={t('calls.hide')}
          desc={t('calls.hideDesc')}
          checked={s.hideFromShare}
          onChange={(hideFromShare) => update({ hideFromShare })}
        />
        <SwitchRow
          title={t('calls.detect')}
          desc={t('calls.detectDesc')}
          checked={s.meetingDetect}
          onChange={(meetingDetect) => update({ meetingDetect })}
        />
        <CallSwitches s={s} update={update} />
        <p className="tiny muted" style={{ marginTop: 6 }}>{t('calls.nextCall')}</p>
      </div>

      <MicCard s={s} update={update} />

      <div className="card">
        <SwitchRow title={t('calls.tray')} desc={t('calls.trayDesc')} checked={s.closeToTray} onChange={(closeToTray) => update({ closeToTray })} />
        <SwitchRow title={t('calls.login')} desc={t('calls.loginDesc')} checked={s.launchAtLogin} onChange={(launchAtLogin) => update({ launchAtLogin })} />
      </div>
    </div>
  );
}

function MicCard({ s, update }: Pick<SectionProps, 's' | 'update'>) {
  const { devices } = useMicrophones();
  return (
    <div className="card">
      <MicPicker value={s.micDeviceId} onChange={(micDeviceId) => void update({ micDeviceId })} devices={devices} />
    </div>
  );
}


/** Switches shared by the desktop and browser versions of "During calls". */
function CallSwitches({ s, update }: Pick<SectionProps, 's' | 'update'>) {
  return (
    <>
      <label className="field" style={{ margin: '4px 0 12px' }}>
        <span className="field-label">{t('calls.auto')}</span>
        <select value={s.autoSuggest} onChange={(e) => update({ autoSuggest: e.target.value as AutoSuggest })}>
          <option value="turn">{t('calls.autoTurn')}</option>
          <option value="questions">{t('calls.autoQuestions')}</option>
          <option value="off">{t('calls.autoOff')}</option>
        </select>
        <span className="field-hint">{t(`calls.autoHint.${s.autoSuggest}`)}</span>
      </label>
      <SwitchRow title={t('calls.notes')} desc={t('calls.notesDesc')} checked={s.liveNotes} onChange={(liveNotes) => update({ liveNotes })} />
      <SwitchRow title={t('calls.panelMode')} desc={t('calls.panelModeDesc')} checked={s.panelMode} onChange={(panelMode) => update({ panelMode })} />
      <SwitchRow title={t('calls.prefetch')} desc={t('calls.prefetchDesc')} checked={s.prefetchAnswers} onChange={(prefetchAnswers) => update({ prefetchAnswers })} />
      <p className="tiny muted" style={{ marginTop: 6 }}>{t('calls.silence')}</p>
    </>
  );
}

/** Settings → Language: the app's own screens, and the language of calls, translations and written notes. */
/** Light or dark screens, on this device. */
function AppearanceCard() {
  const [pref, setPref] = useState<ThemePref>(themePref);
  return (
    <div className="card">
      <h3>{t('settings.appearance')}</h3>
      <div style={{ marginTop: 10 }}>
        <Segmented
          label={t('settings.appearance')}
          value={pref}
          onChange={(p) => { setPref(p); setThemePref(p); }}
          options={[
            { value: 'dark', label: t('settings.themeDark') },
            { value: 'light', label: t('settings.themeLight') },
            { value: 'system', label: t('settings.themeSystem') },
          ]}
        />
      </div>
      <p className="field-hint" style={{ marginTop: 8 }}>{t('settings.appearanceHint')}</p>
    </div>
  );
}

function LanguageSection({ s, update }: SectionProps) {
  const callOptions = [...CALL_LANGUAGES.slice(1)]
    .filter((l) => l.code !== 'multi')
    .map((l) => ({ code: l.code, name: languageName(l.code) }))
    .sort((a, b) => a.name.localeCompare(b.name, uiLanguage()));
  const baseOptions = TRANSLATE_LANGUAGES.map((base) => ({ base, name: baseLanguageName(base) })).sort((a, b) => a.name.localeCompare(b.name, uiLanguage()));
  const system = UI_LANGUAGES.find((l) => l.code === systemUiLanguage())?.label ?? 'English';
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('lang.appTitle')}</h3>
        <label className="field" style={{ marginTop: 10, maxWidth: 420 }}>
          <span className="field-label">{t('lang.app')}</span>
          <select
            value={s.uiLanguage}
            onChange={(e) => {
              applyUiLanguageSetting(e.target.value);
              void update({ uiLanguage: e.target.value });
            }}
          >
            <option value="">{t('lang.appSystem', { name: system })}</option>
            {UI_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>
            ))}
          </select>
          <span className="field-hint">{t('lang.appHint')}</span>
        </label>
      </div>
      <AppearanceCard />
      <div className="card">
        <h3>{t('lang.title')}</h3>
        <div className="grid-2" style={{ marginTop: 10 }}>
          <label className="field">
            <span className="field-label">{t('lang.callIn')}</span>
            <select value={s.language} onChange={(e) => update({ language: e.target.value as CallLanguage })}>
              <option value="en">{languageName('en')}</option>
              <option value="multi">{t('lang.multi')}</option>
              {callOptions.filter((o) => o.code !== 'en').map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
            </select>
            <span className="field-hint">
              {s.language === 'multi'
                ? t('lang.multiHint', { count: MULTI_COVERS.size })
                : t('lang.callHint', { count: TRANSLATE_LANGUAGES.length })}
            </span>
          </label>
          <label className="field">
            <span className="field-label">{t('lang.translate')}</span>
            <select value={s.translateTo} onChange={(e) => update({ translateTo: e.target.value as TranslateLanguage | '' })}>
              <option value="">{t('lang.off')}</option>
              {baseOptions.map((o) => <option key={o.base} value={o.base}>{o.name}</option>)}
            </select>
            <span className="field-hint">{t('lang.translateHint')}</span>
          </label>
          <label className="field">
            <span className="field-label">{t('lang.writeIn')}</span>
            <select value={s.writeIn} onChange={(e) => update({ writeIn: e.target.value as TranslateLanguage | '' })}>
              <option value="">{t('lang.writeInCall')}</option>
              {baseOptions.map((o) => <option key={o.base} value={o.base}>{o.name}</option>)}
            </select>
            <span className="field-hint">{t('lang.writeInHint')}</span>
          </label>
        </div>
        <p className="tiny muted" style={{ marginTop: 6 }}>{t('lang.nextCall')}</p>
      </div>
    </div>
  );
}

/** Browser app: no overlay styles, no hiding from screen share; a floating window opened by hand. */
function WebCallsSection({ s, update }: SectionProps) {
  const floating = window.clariprompt.platform.floating;
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('calls.floatingTitle')}</h3>
        <p className="small muted" style={{ margin: '4px 0 10px' }}>{floating ? t('calls.floatingOn') : t('calls.floatingOff')}</p>
        <Alert kind="warn">{tx('calls.webShareWarn', { entire: <strong>{t('calls.webShareWarn.entire')}</strong> })}</Alert>
      </div>
      {window.clariprompt.install && <InstallCard />}
      <div className="card">
        <CallSwitches s={s} update={update} />
        <p className="tiny muted" style={{ marginTop: 6 }}>{t('calls.nextCallWeb')}</p>
      </div>
      <MicCard s={s} update={update} />
    </div>
  );
}

/** Browser app: install it as an app of its own, the browser's counterpart of the desktop app. */
function InstallCard() {
  const install = window.clariprompt.install!;
  const [state, setState] = useState(install.state());
  useEffect(() => install.onChange(() => setState(install.state())), [install]);
  return (
    <div className="card">
      <div className="card-head">
        <span className="card-icon teal"><Icon name="download" /></span>
        <h3 style={{ flex: 1 }}>{t('install.title')}</h3>
        {state === 'installed' && <span className="badge teal">{t('install.installedBadge')}</span>}
      </div>
      <p className="small muted" style={{ margin: '4px 0 12px' }}>{state === 'installed' ? t('install.installed') : t('install.desc')}</p>
      {state === 'available' && (
        <button className="btn btn-primary" onClick={() => void install.prompt().then(() => setState(install.state()))}>
          <Icon name="download" size="sm" /> {t('install.button')}
        </button>
      )}
      {state === 'manual' && <p className="small text-2">{t('install.manual')}</p>}
    </div>
  );
}

const HOTKEY_LABEL: Record<HotkeyAction, MessageKey> = { toggle: 'sc.toggle', suggest: 'sc.suggest', overlay: 'sc.overlay', screen: 'sc.screen' };
// In the browser the same shortcuts work only while ClariPrompt (or its floating window) is in front.
const HOTKEY_LABEL_WEB: Record<HotkeyAction, MessageKey> = { toggle: 'sc.toggleWeb', suggest: 'sc.suggestWeb', overlay: 'sc.overlayWeb', screen: 'sc.screen' };
/** Desktop: change, turn off or reset each global shortcut, and see whether it works. */
function HotkeysSection({ s, update }: Pick<SectionProps, 's' | 'update'>) {
  const web = isWeb();
  const platform = window.clariprompt.platform;
  // A browser tab can't read the screen, and the floating window needs a browser that has one.
  const actions = HOTKEY_ACTIONS.filter((a) => (a !== 'screen' || platform.screen) && (a !== 'overlay' || platform.floating));
  const labels = web ? HOTKEY_LABEL_WEB : HOTKEY_LABEL;
  const [status, setStatus] = useState<Record<HotkeyAction, HotkeyStatus> | null>(null);
  const [recording, setRecording] = useState<HotkeyAction | null>(null);
  useEffect(() => {
    void window.clariprompt.shortcuts?.state().then(setStatus).catch(() => setStatus(null));
    return window.clariprompt.shortcuts?.onState(setStatus);
  }, []);
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === 'Escape') return setRecording(null);
      const accelerator = acceleratorFromKey(e);
      if (!accelerator) return; // keep listening until a full shortcut is pressed
      setRecording(null);
      void update({ hotkeys: { ...s.hotkeys, [recording]: accelerator } });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, s.hotkeys, update]);

  return (
    <div className="stack">
      <div className="card">
        <h3 style={{ marginBottom: 4 }}>{t('sc.title')}</h3>
        <p className="small muted" style={{ marginBottom: 12 }}>{web ? t('sc.webNote') : t('sc.globalNote')}</p>
        {actions.map((action) => {
          const st = status?.[action];
          return (
            <div key={action} className="shortcut-row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className="text-2" style={{ flex: 1, minWidth: 180 }}>
                {t(labels[action])}
                {st === 'taken' && <span className="badge warn" style={{ marginInlineStart: 8 }}>{t('sc.taken')}</span>}
                {st === 'idle' && <span className="tiny muted" style={{ marginInlineStart: 8 }}>{t('sc.duringCalls')}</span>}
              </span>
              {recording === action ? (
                <span className="small" role="status">{t('sc.pressKeys')}</span>
              ) : s.hotkeys[action] ? (
                <Keys accelerator={s.hotkeys[action]} />
              ) : (
                <span className="small muted">{t('sc.off')}</span>
              )}
              <button className="btn btn-sm btn-ghost" onClick={() => setRecording(recording === action ? null : action)}>
                {recording === action ? t('common.cancel') : t('sc.change')}
              </button>
              {s.hotkeys[action] && <button className="btn btn-sm btn-ghost" onClick={() => void update({ hotkeys: { ...s.hotkeys, [action]: '' } })}>{t('sc.turnOff')}</button>}
              {s.hotkeys[action] !== DEFAULT_HOTKEYS[action] && (
                <button className="btn btn-sm btn-ghost" onClick={() => void update({ hotkeys: { ...s.hotkeys, [action]: DEFAULT_HOTKEYS[action] } })}>{t('sc.reset')}</button>
              )}
            </div>
          );
        })}
      </div>
      <ShortcutsSection localOnly />
    </div>
  );
}

const RETENTION: number[] = [0, 7, 30, 90, 180, 365];

/** Settings → Data: how long calls are kept, backups, and removing everything from this computer. */
function DataSection({ s, update }: SectionProps) {
  const desktop = !isWeb();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function deleteAll() {
    if (!(await askConfirm(desktop ? t('data.deleteConfirm') : t('data.deleteConfirmWeb'), { danger: true, confirmLabel: t('data.deleteAll') }))) return;
    setBusy(true);
    setError('');
    try {
      await window.clariprompt.data!.deleteAll();
      location.reload(); // every screen starts again from the now empty data
    } catch (e) {
      setError(cleanError(e));
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('data.keepTitle')}</h3>
        <label className="field" style={{ marginTop: 10, maxWidth: 420 }}>
          <span className="field-label">{t('data.keep')}</span>
          <select value={s.retentionDays} onChange={(e) => update({ retentionDays: Number(e.target.value) })}>
            {RETENTION.map((d) => <option key={d} value={d}>{d ? tn('data.keepDays', d) : t('data.keepForever')}</option>)}
          </select>
          <span className="field-hint">{t('data.keepHint', { where: here() })}</span>
        </label>
        {!isLocal() && <SwitchRow title={t('data.wipe')} desc={desktop ? t('data.wipeDesc') : t('data.wipeDescWeb')} checked={s.wipeOnSignOut} onChange={(wipeOnSignOut) => update({ wipeOnSignOut })} />}
      </div>
      {window.clariprompt.backup && <BackupCard />}
      {window.clariprompt.data && (
        <div className="card">
          <h3>{desktop ? t('data.deleteTitle') : t('data.deleteTitleWeb')}</h3>
          <p className="small muted" style={{ margin: '4px 0 12px' }}>{desktop ? t('data.deleteDesc') : t('data.deleteDescWeb')}</p>
          <button className="btn btn-danger-ghost" disabled={busy} onClick={() => void deleteAll()}>
            <Icon name="trash" size="sm" /> {t('data.deleteAll')}
          </button>
          {error && <div style={{ marginTop: 12 }}><Alert>{error}</Alert></div>}
        </div>
      )}
    </div>
  );
}

const WEB_SHORTCUTS: [string[], MessageKey][] = [
  [['Ctrl', 'Enter'], 'sc.feedback'],
];

// Desktop: inside ClariPrompt only (the global ones are listed and changed above them).
const SHORTCUTS = (): [string[], MessageKey][] => [
  [['Ctrl', `1–${Math.min(9, visibleTabs().length)}`], 'sc.switch'],
  [['Ctrl', 'Enter'], 'sc.feedback'],
];

function ShortcutsSection({ localOnly = false }: { localOnly?: boolean }) {
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>{localOnly ? t('sc.inApp') : t('sc.title')}</h3>
      {isWeb() && <p className="small muted" style={{ marginBottom: 10 }}>{t('sc.webNote')}</p>}
      {(isWeb() ? WEB_SHORTCUTS : SHORTCUTS()).map(([keys, what]) => (
        <div key={what} className="shortcut-row">
          <span className="text-2" style={{ flex: 1 }}>{t(what)}</span>
          {keys.map((k) => <span key={k} className="kbd" style={{ marginInlineStart: 4 }} dir="ltr">{k}</span>)}
        </div>
      ))}
    </div>
  );
}

function AboutSection() {
  return (
    <div className="stack">
      <div className="card">
        <h3>{t('about.title')}</h3>
        <p className="small text-2">{t('product.description')}</p>
      </div>
      <div className="card">
        <div className="card-head">
          <span className="card-icon teal">
            <Icon name="lock" />
          </span>
          <div>
            <h3>{t('about.dataTitle', { where: here() })}</h3>
            <div className="sub">{isWeb() ? t('about.dataWeb') : t('about.dataDesktop')}</div>
          </div>
        </div>
        <p className="small text-2">
          {t('about.processing')}
        </p>
      </div>
      <div className="card">
        <div className="row wrap">
          <button className="btn" onClick={() => window.clariprompt.web.open('help')}>
            <Icon name="help" size="sm" /> {t('common.helpCenter')}
          </button>
          <button className="btn btn-ghost" onClick={() => window.clariprompt.web.open('privacy')}>{t('common.privacyPolicy')}</button>
          <button className="btn btn-ghost" onClick={() => window.clariprompt.web.open('terms')}>{t('common.terms')}</button>
          <button className="btn btn-ghost" onClick={() => window.clariprompt.web.open('report')}>{t('about.reportAI')}</button>
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>{t('about.reportAIHint')}</p>
      </div>
    </div>
  );
}

/** A file copy of profiles, notes and calls: the browser can lose its data, and a PC can be replaced. */
function BackupCard() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ kind: 'success', text }); // '' = the user cancelled
    } catch (e) {
      setMessage({ kind: 'error', text: cleanError(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <h3>{t('backup.title')}</h3>
      {isWeb() ? (
        <>
          <p className="small muted" style={{ margin: '4px 0 14px' }}>{t('backup.p1')}</p>
          <p className="small muted">{t('backup.p2')}</p>
        </>
      ) : (
        <p className="small muted" style={{ margin: '4px 0 14px' }}>{t('backup.desktop')}</p>
      )}
      <div className="row wrap">
        <button className="btn" disabled={busy} onClick={() => void run(async () => ((await window.clariprompt.backup!.export()) ? (isWeb() ? t('backup.downloaded') : t('backup.saved')) : ''))}>
          <Icon name="file" size="sm" /> {isWeb() ? t('backup.download') : t('backup.save')}
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => void run(() => window.clariprompt.backup!.import())}>
          <Icon name="refresh" size="sm" /> {t('backup.restore')}
        </button>
      </div>
      {message && <div style={{ marginTop: 12 }}><Alert kind={message.kind}>{message.text}</Alert></div>}
    </div>
  );
}
