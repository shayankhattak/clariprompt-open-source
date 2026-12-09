import { useEffect, useState } from 'react';
import type { UpdateState } from '../bridge';
import { t } from '../i18n';
import { Alert, Icon } from './ui';
import { WhatsNewButton } from './WhatsNew';

function useUpdates() {
  const api = window.clariprompt.updates;
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!api) return;
    let active = true, eventReceived = false;
    const off = api.onState(next => { eventReceived = true; if (active) setState(next); });
    void api.state().then(next => { if (active && !eventReceived) setState(next); }, () => undefined);
    return () => { active = false; off(); };
  }, [api]);
  return { api, state, setState };
}

export function UpdatesSection({ running = false, required = false }: { running?: boolean; required?: boolean }) {
  const { api, state, setState } = useUpdates();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!api) return null;
  const downloading = state?.status === 'downloading';
  const checking = state?.status === 'checking';
  const ready = state?.status === 'ready';
  const store = state?.channel === 'store';
  const available = state?.available ?? (ready || downloading ? state?.version : undefined);
  const hasAction = !!state && (ready || !!state.available || store || required);
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); }
    catch { setError(t('update.actionError')); }
    finally { setBusy(false); }
  };
  return <div className="card updates-card" data-update-status={state?.status ?? 'loading'}>
    <div className="card-head"><span className="card-icon"><Icon name="download" /></span><div><h3>{t('update.title')}</h3>{state?.currentVersion && <p className="small muted">{t('update.currentVersion', { version: state.currentVersion })}</p>}</div></div>
    <div role="status" className="update-status">
      {!state ? t('common.loading') : checking ? t('update.checking') : downloading ? t('update.downloading') : ready ? t('update.ready') : available ? t('update.available', { version: available }) : state.status === 'error' ? t('update.checkError') : state.checkedAt ? t('update.current') : t('update.checkHint')}
    </div>
    {downloading && <div className="update-progress"><progress max={100} value={state?.progress ?? 0} aria-label={t('update.downloading')} /><span>{Math.round(state?.progress ?? 0)}%</span></div>}
    <p className="small muted">{t(store ? 'update.storeHint' : state?.supported ? 'update.installerHint' : 'update.manualHint')}</p>
    <div className="row wrap">
      {hasAction && !downloading && <button className="btn btn-primary" disabled={busy || running || checking || (!!state?.supported && !ready)} onClick={() => void run(() => api.install())}><Icon name="download" size="sm" />{t(ready ? 'update.restart' : store && !available && !required ? 'update.openStore' : state?.supported ? 'update.restart' : 'update.now')}</button>}
      <button className="btn" disabled={busy || !state || checking || downloading || ready} onClick={() => void run(async () => { setState(await api.check()); })}><Icon name="refresh" size="sm" />{t(checking ? 'update.checking' : 'update.check')}</button>
    </div>
    {running && hasAction && <p className="small muted">{t('update.stopCall')}</p>}
    {error && <Alert>{error}</Alert>}
    <WhatsNewButton />
  </div>;
}

/** Keep an available update visible from every desktop screen. */
export function UpdateNotice({ running }: { running: boolean }) {
  const { api, state } = useUpdates();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!api || !state || (!state.available && state.status !== 'ready' && state.status !== 'downloading')) return null;
  const downloading = state.status === 'downloading';
  return <div className="update-notice">
    <p className="small">{t(downloading ? 'update.downloading' : 'update.available', { version: state.available ?? state.version ?? '' })}{downloading && ` ${Math.round(state.progress ?? 0)}%`}</p>
    {!downloading && <button className="btn btn-sm btn-primary" disabled={running || busy} onClick={async () => {
      setBusy(true); setError('');
      try { await api.install(); } catch { setError(t('update.actionError')); } finally { setBusy(false); }
    }}><Icon name="download" size="sm" />{t(state.status === 'ready' ? 'update.restart' : 'update.now')}</button>}
    {running && !downloading && <p className="small muted">{t('update.stopCall')}</p>}
    {error && <p className="small" role="alert">{error}</p>}
  </div>;
}
