import { useEffect, useState } from 'react';
import type { z } from 'zod';
import type { RemoteFollowUp } from '@clariprompt/shared/follow-ups';
import type { WorkflowAction, WorkflowState } from '@clariprompt/shared/workflow';
import { cleanError } from '../liveState';
import { Alert } from './ui';

export function FollowUpDeliveryPanel({ state, onAction, callId, consent = false }: { state: WorkflowState; onAction: (a: WorkflowAction) => Promise<unknown>; callId?: string; consent?: boolean }) {
  const api = window.clariprompt.followUps;
  const [remote, setRemote] = useState<z.infer<typeof RemoteFollowUp>[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!api) return;
    let active = true;
    const refresh = () => api.list().then(j => { if (active) setRemote(j); }).catch(e => active && setError(cleanError(e)));
    void refresh(); const timer = setInterval(() => void refresh(), 15000);
    return () => { active = false; clearInterval(timer); };
  }, [api, callId]);
  if (!api) return null;
  async function run(work: () => Promise<void>) { setError(''); setBusy(true); try { await work(); setRemote(await api!.list()); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); } }
  const jobs = [...new Set([...state.followUpDeliveries.map(j => j.callId), ...remote.map(j => j.callId)])].filter(id => !callId || id === callId);
  // After a call with nothing queued (and nothing to set up), the panel has nothing to say.
  if (!consent && !jobs.length && !error) return null;
  return <section lang="en" className="card stack"><h3>Follow-up delivery</h3>{error && <Alert>{error}</Alert>}
    {consent && <><p>Choose clients whose future booking follow-ups this device may send automatically after a summary. AI-generated wording will be sent without individual review. The recipient, subject and email body are uploaded for delivery through ClariPrompt; replies go to your account email.</p><p className="small muted">Applies to future calls linked to recent ClariPrompt bookings. Existing drafts are not sent when you enable this. A two-minute delay allows cancellation. Draft creation must also be enabled above.</p>{state.contacts.filter(c => c.email).map(c => <label className="check-row" key={c.id}><input type="checkbox" disabled={busy} checked={state.intelligence.followUpContacts.includes(c.id)} onChange={e => { const enabled = e.target.checked; void run(async () => {
      await onAction({ type: 'follow-up-consent', contactId: c.id, enabled });
      if (!enabled) {
        const ids = new Set(state.links.filter(l => l.contactId === c.id).map(l => l.callId));
        for (const j of await api.list()) if (ids.has(j.callId) && j.status === 'pending') await api.cancel(j.callId);
      }
    }); }} />Automatically send future follow-ups to {c.name} ({c.email})</label>)}{!state.contacts.some(c => c.email) && <p>Add a contact with an email address in Meetings first.</p>}</>}
    {!jobs.length && <p className="small muted">No queued follow-ups.</p>}
    {jobs.map(id => {
      const local = state.followUpDeliveries.find(j => j.callId === id), server = remote.find(j => j.callId === id);
      const status = server?.status || local?.status || 'pending';
      return <article className="workflow-task" key={id}><div><strong>{state.followUps.find(d => d.callId === id)?.subject || 'Call follow-up'}</strong><p className="small muted">{status === 'pending' && !server ? 'Waiting on this device' : status === 'pending' ? 'Queued on the service' : status}{local?.error && !server ? ` · ${local.error}` : ''}</p></div>{(status === 'pending' || status === 'queued') && <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { if (server) await api.cancel(id); if (local) await onAction({ type: 'follow-up-delivery', delivery: { ...local, status: 'canceled', error: '' } }); })}>Cancel delivery</button>}{status === 'failed' && !server && local && <button className="btn btn-sm" disabled={busy} onClick={() => void run(async () => { await onAction({ type: 'follow-up-delivery', delivery: { ...local, status: 'pending', attempts: 0, nextAt: Date.now(), error: '' } }); })}>Retry queueing</button>}</article>;
    })}
    {jobs.length > 0 && <p className="tiny muted">“Sent” means the email provider accepted it; arrival can take a moment. A follow-up that has started sending can no longer be cancelled.</p>}
  </section>;
}
