import { useCallback, useEffect, useRef, useState } from 'react';
import { canPurchase, isLocal, isWeb } from '../bridge';
import { AccountProvider, callTimeEstimate, creditsLeft, shownCredits, useAccount } from './account';
import { HistoryView } from './HistoryView';
import { LiveView } from './LiveView';
import { PracticeView } from './PracticeView';
import { ProfilesView } from './ProfilesView';
import { SettingsView, type SettingsSection } from './SettingsView';
import { UpdateNotice, UpdatesSection } from './UpdatesSection';
import { WhatsNewNotice } from './WhatsNew';
import { ServiceStatusNotice } from './ServiceStatusNotice';
import { MeetingsView } from './MeetingsView';
import { IntelligenceView } from './IntelligenceView';
import { WorkHub } from './WorkHub';
import type { PreparedMeeting } from '@clariprompt/shared/workflow';
import { SignIn } from './SignIn';
import { initTheme } from './theme';
import { NAV_GROUPS, tabAvailable, useScreenState, useWorkspaceNavigation, visibleTabs } from './navigation';
import { BrandName, ConfirmHost, confirmLeave, Icon, initials, Logo, type IconName } from './ui';
import { applyUiLanguageSetting, formatDate, t, uiLanguage, useUiLanguage, type MessageKey } from '../i18n';

export type Tab = 'live' | 'practice' | 'history' | 'profiles' | 'settings' | 'meetings' | 'memory' | 'work';
export type Navigate = (tab: Tab, section?: SettingsSection) => void;

const TAB_META: Record<Tab, { label: MessageKey; icon: IconName }> = {
  live: { label: 'nav.live', icon: 'mic' },
  practice: { label: 'nav.practice', icon: 'target' },
  history: { label: 'nav.history', icon: 'history' },
  profiles: { label: 'nav.profiles', icon: 'folder' },
  settings: { label: 'nav.settings', icon: 'sliders' },
  meetings: { label: 'nav.meetings', icon: 'users' },
  memory: { label: 'nav.memory', icon: 'sparkle' },
  work: { label: 'nav.work', icon: 'briefcase' },
};

export function App() {
  useUiLanguage(); // re-render every screen when the language changes
  useEffect(() => {
    window.clariprompt.settings.get().then((s) => applyUiLanguageSetting(s.uiLanguage ?? '')).catch(() => undefined);
    initTheme();
  }, []);
  return (
    <AccountProvider>
      <Gate />
      <ConfirmHost />
    </AccountProvider>
  );
}

function Gate() {
  const { state, loading } = useAccount();
  const [forceSignIn, setForceSignIn] = useState(false); // dev screenshots only
  useEffect(() => {
    window.__showSignIn = () => setForceSignIn(true);
  }, []);

  if (loading) {
    return (
      <div className="splash loading-screen" role="status">
        <div className="loading-emblem"><Logo className="brand-mark" /></div>
        <p>{t('common.loading')}</p>
      </div>
    );
  }
  if (!state.signedIn || forceSignIn) return <SignIn />;
  if (state.updateRequired) return <UpdateRequired />;
  return <Shell key={state.account?.id ?? state.account?.email} />;
}

/** The service no longer accepts this version. The installed app updates itself; other builds link to the download page. */
function UpdateRequired() {
  return (
    <div className="splash update-screen"><div className="update-card"><span className="page-symbol"><Icon name="download" size="lg" /></span><h1>{t('update.title')}</h1><p>{t('update.required')}</p>
      {window.clariprompt.updates ? <UpdatesSection required /> : <button onClick={() => window.location.reload()}>{t('common.tryAgain')}</button>}
    </div></div>
  );
}

function Shell() {
  const [tab, setTab] = useWorkspaceNavigation();
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [section, setSection] = useScreenState<SettingsSection>('settings.section', 'account');
  const [running, setRunning] = useState(false);
  const [prepared, setPrepared] = useState<PreparedMeeting | null>(null);
  useEffect(() => {
    if (!tabAvailable(tab)) setTab('live', true);
  }, [tab]);

  const navigate = useCallback<Navigate>((t, s) => {
    if (t !== tabRef.current && !confirmLeave()) return; // unsaved profile edits
    setTab(t);
    if (s) setSection(s);
  }, []);

  // Ctrl+1… switches screens in sidebar order (desktop only: in a browser those keys switch browser tabs).
  useEffect(() => {
    if (isWeb()) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const order = visibleTabs();
      const i = Number(e.key) - 1;
      if (i >= 0 && i < order.length) {
        e.preventDefault();
        if (order[i] !== tabRef.current && !confirmLeave()) return;
        setTab(order[i]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onRunningChange = useCallback((r: boolean) => setRunning(r), []);

  return (
    <div className="shell">
      <a className="skip" href="#main">{t('nav.skip')}</a>
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <BrandName />
        </div>
        <nav className="nav" aria-label={t('nav.workspaceAria')}>
          {NAV_GROUPS.map((group) => {
            const tabs = group.tabs.filter(tabAvailable);
            if (!tabs.length) return null;
            return (
              <div key={group.label} className="nav-group" role="group" aria-labelledby={`nav-${group.label}`}>
                <div id={`nav-${group.label}`} className="workspace-label eyebrow">{t(group.label)}</div>
                {tabs.map((id) => <NavItem key={id} id={id} current={tab} running={running} onPick={setTab} />)}
              </div>
            );
          })}
          <div className="nav-group nav-group-end">
            <NavItem id="settings" current={tab} running={running} onPick={setTab} />
          </div>
        </nav>
        <UpdateNotice running={running} />
        <SidebarFoot onNavigate={navigate} />
      </aside>

      <main className="main" data-screen={tab} id="main" tabIndex={-1}>
        <WhatsNewNotice running={running} />
        {!isLocal() && <ServiceStatusNotice />}
        {/* Kept mounted so switching screens doesn't stop a running call or practice session. */}
        <div style={{ display: tab === 'live' ? 'block' : 'none' }}>
          <LiveView visible={tab === 'live'} onNavigate={navigate} onRunningChange={onRunningChange} prepared={prepared} onPreparedConsumed={() => setPrepared(null)} />
        </div>
        <div style={{ display: tab === 'practice' ? 'block' : 'none' }}>
          <PracticeView visible={tab === 'practice'} onNavigate={navigate} />
        </div>
        {tab === 'history' && <HistoryView visible onRetention={() => navigate('settings', 'data')} />}
        {tab === 'memory' && window.clariprompt.workflow && <IntelligenceView />}
        {tab === 'work' && window.clariprompt.workspace && <WorkHub callRunning={running} onPrepare={p => { if (running) return; setPrepared(p); navigate('live'); }} />}
        {tab === 'meetings' && window.clariprompt.workflow && <MeetingsView callRunning={running} onPrepare={meeting => { if (running) return; setPrepared(meeting); navigate('live'); }} />}
        {tab === 'profiles' && <ProfilesView onNavigate={navigate} />}
          {tab === 'settings' && <SettingsView section={section} onSection={setSection} running={running} />}
      </main>
    </div>
  );
}

/** One sidebar entry. Its shortcut number follows the visible order, so the hint always matches the key. */
function NavItem({ id, current, running, onPick }: { id: Tab; current: Tab; running: boolean; onPick: (tab: Tab) => void }) {
  const meta = TAB_META[id];
  const n = visibleTabs().indexOf(id) + 1;
  return (
    <button
      data-nav={id}
      aria-current={current === id ? 'page' : undefined}
      className={`nav-item ${current === id ? 'active' : ''}`}
      onClick={() => (id === current || confirmLeave()) && onPick(id)}
      title={isWeb() || n > 9 ? t(meta.label) : t('nav.shortcutTitle', { label: t(meta.label), n })}
    >
      <Icon name={meta.icon} />
      {t(meta.label)}
      {!uiLanguage().startsWith('en') && ['work', 'meetings', 'memory'].includes(id) && <small className="badge" title={t('locale.professionalEnglish')}>{t('locale.englishOnly')}</small>}
      {id === 'live' && running ? <span className="live-dot" title={t('nav.listening')} /> : !isWeb() && n <= 9 && <span className="kbd">Ctrl {n}</span>}
    </button>
  );
}

function SidebarFoot({ onNavigate }: { onNavigate: Navigate }) {
  const { state } = useAccount();
  const a = state.account;
  const left = creditsLeft(state);
  const c = a?.credits;
  const pct = c && c.includedTotal > 0 ? Math.min(100, (c.included / c.includedTotal) * 100) : 0;
  const low = left !== null && left < 20;
  const noPlan = !!a && !a.plan;

  if (isLocal()) return <div className="sidebar-foot">
    <div className="credits-card"><strong>Local workspace</strong><p className="small muted">Your data stays on this device. Connected providers bill your own accounts.</p>
      <button className="btn btn-sm" onClick={() => onNavigate('settings', 'account')}>AI providers</button>
      <button className="btn btn-sm btn-ghost" onClick={() => void window.clariprompt.web.open('help')}>GitHub project</button>
    </div>
  </div>;

  return (
    <div className="sidebar-foot">
      <div className="credits-card">
        <div className="credits-top">
          <span className="eyebrow">{t('sidebar.credits')}</span>
          {state.offline && <span className="badge warn">{t('common.offline')}</span>}
        </div>
        <div className="credits-num">
          {left===null ? '—' : shownCredits(left)}
          <small>{t('sidebar.left')}</small>
        </div>
        {left !== null && left > 0 && <div className="tiny muted" title={t('credits.estimateHint')}>{callTimeEstimate(left)}</div>}
        {c && c.includedTotal > 0 && (
          <div className={`bar ${low ? 'low' : ''}`} style={{ marginTop: 8 }} title={t('sidebar.monthlyLeft', { left: Math.floor(c.included), total: c.includedTotal })}>
            <i style={{ width: `${pct}%` }} />
          </div>
        )}
        {c?.resetsAt && <div className="tiny muted" style={{ marginTop: 6 }}>{t('sidebar.resets', { date: formatDate(c.resetsAt, { day: 'numeric', month: 'short' }) })}</div>}
        {a?.trial && <div className="tiny muted">{a.trial.exhausted ? t('sidebar.trialFinished') : t('sidebar.trialEnds', { date: formatDate(a.trial.endsAt, { day: 'numeric', month: 'short' }) })}</div>}
        {canPurchase() && <button className={`btn btn-sm ${low || noPlan ? 'btn-primary' : ''}`} onClick={() => window.clariprompt.web.open(noPlan ? 'plans' : 'topup')}>
          <Icon name={noPlan ? 'star' : 'plus'} size="sm" />
          {a?.trial ? t('sidebar.startPaid') : noPlan ? t('sidebar.choosePlan') : t('sidebar.getCredits')}
        </button>}
      </div>
      <button className="account-row" onClick={() => onNavigate('settings', 'account')} title={t('sidebar.accountTitle')}>
        <span className="avatar">{initials(a?.email ?? '?')}</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <div className="account-email">{a?.email ?? t('sidebar.account')}</div>
          <div className="account-plan">{a?.plan || t('sidebar.noPlan')}</div>
        </span>
        <Icon name="chevronRight" size="sm" className="muted" />
      </button>
    </div>
  );
}
