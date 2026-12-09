import { useEffect, useState, type ReactNode } from 'react';
import type { IntegrationsPatch, IntegrationsView, IntegrationTarget } from '@clariprompt/shared/integrations';
import { cleanError } from '../liveState';
import { Alert, Icon, SwitchRow } from './ui';
import { t } from '../i18n';

/** Settings → Integrations: Slack (incoming webhook) and any webhook URL. Desktop only. */
export function IntegrationsSettings() {
  const api = window.clariprompt.integrations;
  const [view, setView] = useState<IntegrationsView | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<{ target: IntegrationTarget; ok: boolean; message: string } | null>(null);

  useEffect(() => {
    api?.get().then(setView).catch((e) => setError(cleanError(e)));
    return api?.onResult(() => { void api.get().then(setView).catch(() => undefined); });
  }, [api]);

  if (!api) {
    return (
      <div className="card">
        <h3>{t('integ.title')}</h3>
        <p className="small muted" style={{ marginTop: 6 }}>{t('integ.webOnly')}</p>
      </div>
    );
  }

  const save = async (patch: IntegrationsPatch) => {
    setError('');
    try {
      setView(await api.set(patch));
      return true;
    } catch (e) {
      setError(cleanError(e));
      return false;
    }
  };
  const test = async (target: IntegrationTarget) => {
    setStatus(null);
    try {
      await api.test(target);
      setStatus({ target, ok: true, message: target === 'slack' ? t('integ.testSlack') : t('integ.testWebhook') });
    } catch (e) {
      setStatus({ target, ok: false, message: cleanError(e) });
    }
  };

  if (!view) return <div className="card">{error ? <Alert>{error}</Alert> : <p role="status">{t('common.loading')}</p>}</div>;

  return (
    <div className="stack">
      {error && <Alert>{error}</Alert>}
      {!!view.deliveries?.length && <div className="card stack" lang="en"><h3>Delivery queue</h3><p className="small muted">Temporary failures retry while the Windows app is running. The queue resumes after restart. A receiver may get a duplicate after an interrupted acknowledgement; custom webhooks can deduplicate the delivery ID.</p>{view.deliveries.filter(j => j.status !== 'delivered').map(j => <div className="workflow-task" key={j.id}><div><strong>{j.target === 'slack' ? 'Slack' : 'Webhook'} · {j.status === 'pending' ? 'Queued' : 'Needs attention'}</strong><p className="small">{j.error}</p><span className="tiny muted">Attempts: {j.attempts}{j.status === 'pending' && j.nextAt > Date.now() ? ` · Retry after ${new Date(j.nextAt).toLocaleTimeString()}` : ''}</span></div><button className="btn btn-sm" onClick={() => void api.retry?.(j.id).then(() => api.get()).then(setView).catch(e => setError(cleanError(e)))}>Retry now</button></div>)}</div>}
      <Destination
        target="slack"
        title={t('integ.slack')}
        icon="chat"
        intro={t('integ.slackIntro')}
        placeholder="https://hooks.slack.com/services/…"
        configured={view.slack.configured}
        hint={view.slack.hint}
        auto={view.slack.auto}
        status={status?.target === 'slack' ? status : null}
        onSaveUrl={(url) => save({ slackUrl: url })}
        onAuto={(on) => void save({ slackAuto: on })}
        onTest={() => test('slack')}
      />
      <Destination
        target="webhook"
        title={t('integ.webhook')}
        icon="send"
        intro={t('integ.webhookIntro')}
        placeholder="https://hooks.zapier.com/hooks/catch/…"
        configured={view.webhook.configured}
        hint={view.webhook.hint}
        auto={view.webhook.auto}
        status={status?.target === 'webhook' ? status : null}
        onSaveUrl={(url) => save({ webhookUrl: url })}
        onAuto={(on) => void save({ webhookAuto: on })}
        onTest={() => test('webhook')}
      >
        {view.webhook.configured && <SecretField signed={view.webhook.signed} onSave={(secret) => save({ webhookSecret: secret })} />}
      </Destination>
      <div className="card">
        <SwitchRow
          title={t('integ.transcript')}
          desc={t('integ.transcriptDesc')}
          checked={view.includeTranscript}
          onChange={(includeTranscript) => void save({ includeTranscript })}
        />
        <p className="tiny muted" style={{ marginTop: 6 }}>
          {t('integ.footer')}
        </p>
      </div>
    </div>
  );
}

function Destination(p: {
  target: IntegrationTarget;
  title: string;
  icon: 'chat' | 'send';
  intro: ReactNode;
  placeholder: string;
  configured: boolean;
  hint: string;
  auto: boolean;
  status: { ok: boolean; message: string } | null;
  onSaveUrl: (url: string) => Promise<boolean>;
  onAuto: (on: boolean) => void;
  onTest: () => Promise<void>;
  children?: ReactNode;
}) {
  const [url, setUrl] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  const showForm = !p.configured || editing;
  return (
    <div className="card">
      <div className="card-head">
        <span className="card-icon"><Icon name={p.icon} /></span>
        <h3 style={{ flex: 1 }}>{p.title}</h3>
        {p.configured && <span className="badge teal"><Icon name="check" size="sm" /> {t('integ.connected')}</span>}
      </div>
      <p className="small muted" style={{ margin: '0 0 12px' }}>{p.intro}</p>
      {showForm ? (
        <form
          className="row"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => { if (url.trim() && (await p.onSaveUrl(url))) { setUrl(''); setEditing(false); } });
          }}
        >
          <input style={{ flex: 1, minWidth: 0 }} type="url" aria-label={t('integ.urlAria', { name: p.title })} placeholder={p.placeholder} value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} />
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !url.trim()}>{t('common.save')}</button>
          {editing && <button className="btn btn-sm btn-ghost" type="button" onClick={() => { setEditing(false); setUrl(''); }}>{t('common.cancel')}</button>}
        </form>
      ) : (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <code className="small" dir="ltr">{p.hint}</code>
            <span className="spacer" />
            <button className="btn btn-sm" disabled={busy} onClick={() => void run(p.onTest)}>
              {busy ? <span className="spinner" style={{ width: 12, height: 12 }} /> : <Icon name="send" size="sm" />} {t('integ.sendTest')}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setEditing(true)}>{t('common.change')}</button>
            <button className="btn btn-sm btn-danger-ghost" onClick={() => void run(() => p.onSaveUrl(''))}>{t('integ.disconnect')}</button>
          </div>
          <div style={{ marginTop: 10 }}>
            <SwitchRow
              title={t('integ.auto')}
              desc={t('integ.autoDesc')}
              checked={p.auto}
              onChange={p.onAuto}
            />
          </div>
          {p.children}
        </>
      )}
      {p.status && <div style={{ marginTop: 10 }}><Alert kind={p.status.ok ? 'success' : 'error'}>{p.status.message}</Alert></div>}
    </div>
  );
}

function SecretField({ signed, onSave }: { signed: boolean; onSave: (secret: string) => Promise<boolean> }) {
  const [secret, setSecret] = useState('');
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <p className="tiny muted" style={{ marginTop: 8 }}>
        {signed ? t('integ.signed') : t('integ.unsigned')}{' '}
        <button className="text-button" onClick={() => setOpen(true)}>{signed ? t('integ.secretChange') : t('integ.secretAdd')}</button>
      </p>
    );
  }
  return (
    <form
      className="field"
      style={{ marginTop: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(secret).then((ok) => { if (ok) { setSecret(''); setOpen(false); } });
      }}
    >
      <span className="field-label">{t('integ.secretLabel')}</span>
      <div className="row" style={{ gap: 8 }}>
        <input style={{ flex: 1, minWidth: 0 }} type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={t('integ.secretPlaceholder')} />
        <button className="btn btn-sm btn-primary" type="submit">{t('common.save')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
      </div>
      <span className="field-hint">{t('integ.secretHint')}</span>
    </form>
  );
}
