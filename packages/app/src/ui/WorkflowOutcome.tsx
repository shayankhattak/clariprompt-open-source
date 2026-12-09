import { useEffect, useState } from 'react';
import type { CallSummary } from '@clariprompt/shared/types';
import { emptyWorkflow, followUpText, mailtoDraft, type FollowUp, type Task, type WorkflowAction, type WorkflowState } from '@clariprompt/shared/workflow';
import { Alert, useUnsavedChanges } from './ui';
import { cleanError } from '../liveState';
import { FollowUpDeliveryPanel } from './FollowUpDeliveryPanel';

export function TaskList({ state, onAction, callId }: { state: WorkflowState; onAction: (action: WorkflowAction) => Promise<unknown>; callId?: string }) {
  const [filter, setFilter] = useState<'open' | 'all'>('open'), [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  useUnsavedChanges(!!editing);
  const tasks = state.tasks.filter(t => (!callId || t.callId === callId) && (filter === 'all' || !t.done)).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  return <div lang="en" className="stack"><div className="workflow-toolbar"><button className="btn btn-sm" onClick={() => setAdding(true)}>Add task</button><label>Show<select value={filter} onChange={e => setFilter(e.target.value as 'open' | 'all')}><option value="open">Open tasks</option><option value="all">All tasks</option></select></label></div>
    {!tasks.length && <p className="muted">No {filter === 'open' ? 'open ' : ''}tasks yet.</p>}
    {tasks.map(task => <div className="workflow-task" key={task.id}><input type="checkbox" aria-label={`Complete ${task.title}`} checked={task.done} onChange={e => void onAction({ type: 'task', task: { ...task, done: e.target.checked } })} /><div><strong className={task.done ? 'task-done' : ''}>{task.title}</strong><div className="small muted">{task.owner || 'Unassigned'}{task.due ? ` · Due ${task.due}` : ''}{task.callId ? ' · From a call' : ''}</div></div><button className="btn btn-sm" onClick={() => setEditing(task)}>Edit</button></div>)}
    {(adding || editing) && <TaskEditor key={editing?.id || 'new'} initial={editing || { id: crypto.randomUUID(), title: '', owner: 'Me', due: '', done: false, callId: callId || null, contactId: null, source: '' }} onClose={() => { setAdding(false); setEditing(null); }} onAction={onAction} />}
  </div>;
}
function TaskEditor({ initial, onClose, onAction }: { initial: Task; onClose: () => void; onAction: (a: WorkflowAction) => Promise<unknown> }) {
  const [task, setTask] = useState(initial), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useUnsavedChanges(JSON.stringify(task) !== JSON.stringify(initial));
  async function save(action: WorkflowAction) { setBusy(true); try { if (await onAction(action) !== false) onClose(); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); } }
  return <form className="card stack" onSubmit={e => { e.preventDefault(); void save({ type: 'task', task }); }}><label>Task<input required maxLength={1000} value={task.title} onChange={e => setTask({ ...task, title: e.target.value })} /></label><div className="workflow-form-grid"><label>Owner<input maxLength={254} value={task.owner} onChange={e => setTask({ ...task, owner: e.target.value })} /></label><label>Due date<input type="date" value={task.due} onChange={e => setTask({ ...task, due: e.target.value })} /></label></div>{error && <Alert>{error}</Alert>}<div className="workflow-toolbar"><button disabled={busy} className="btn btn-primary">Save task</button><button type="button" className="btn" onClick={onClose}>Cancel</button>{initial.title && <button disabled={busy} type="button" className="btn btn-danger-ghost" onClick={() => void save({ type: 'remove-task', id: task.id })}>Delete task</button>}</div></form>;
}

export function WorkflowOutcome({ callId, summary }: { callId: string; summary: CallSummary }) {
  const api = window.clariprompt.workflow!;
  const [state, setState] = useState<WorkflowState>(emptyWorkflow), [draft, setDraft] = useState<FollowUp | null>(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  useEffect(() => {
    let active = true;
    void api.get().then(s => {
      if (!active) return; setState(s);
      const contact = s.contacts.find(c => c.id === s.links.find(l => l.callId === callId)?.contactId);
      setDraft(s.followUps.find(d => d.callId === callId) || { callId, to: contact?.email || '', subject: summary.title || 'Following up on our call', body: summary.followUpEmail || summary.summary, bookingUrl: s.bookingUrl, reviewed: false });
    }).catch(e => active && setError(cleanError(e)));
    return () => { active = false; };
  }, [callId]);
  async function act(action: WorkflowAction) { const next = await api.act(action); setState(next); return next; }
  async function run(work: () => Promise<void>) { setError(''); setNotice(''); setBusy(true); try { await work(); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); } }
  const update = (patch: Partial<FollowUp>) => { setDraft(d => d ? { ...d, ...patch, reviewed: false } : d); setDirty(true); };
  if (!draft) return <p role="status">{error || 'Loading follow-up…'}</p>;
  const contactId = state.links.find(l => l.callId === callId)?.contactId || null;
  const bookingId = state.links.find(l => l.callId === callId)?.meetingId;
  const suggestions = [...summary.myActions.map(title => ({ title, owner: 'Me', source: 'mine:' + title.slice(0, 1000) })), ...summary.othersActions.map(title => ({ title, owner: state.contacts.find(c => c.id === contactId)?.name || 'Them', source: 'theirs:' + title.slice(0, 1000) }))];
  return <div lang="en" className="stack workflow-outcome">
    {error && <Alert>{error}</Alert>}{notice && <Alert kind="success">{notice}</Alert>}
    <section className="card stack"><h3>Turn next steps into tasks</h3><label>Link this call to a contact<select value={contactId || ''} disabled={busy} onChange={e => void run(async () => { const next = await act({ type: 'link', callId, contactId: e.target.value || null, meetingId: state.links.find(l => l.callId === callId)?.meetingId || null }); const c = next.contacts.find(c => c.id === e.target.value); if (c?.email) update({ to: c.email }); })}><option value="">No contact</option>{state.contacts.map(c => <option key={c.id} value={c.id}>{c.name} {c.email ? `(${c.email})` : ''}</option>)}</select></label>
    {suggestions.map((a, i) => { const accepted = state.tasks.some(t => t.callId === callId && t.source === a.source); return <div className="workflow-task" key={i}><div><span>{a.title}</span><div className="tiny muted">{a.owner}</div></div><button className="btn btn-sm" disabled={busy || accepted} onClick={() => void run(async () => { await act({ type: 'task', task: { id: crypto.randomUUID(), callId, contactId, title: a.title.slice(0, 1000), owner: a.owner, due: '', done: false, source: a.source } }); })}>{accepted ? 'Added' : 'Accept task'}</button></div>; })}
    <TaskList state={state} callId={callId} onAction={act} /></section>
    <section className="card stack"><h3>Review your follow-up</h3><p className="small muted">Edit the draft, add your next-meeting link, then review it before opening your email app.</p>
      <label>To<input type="email" maxLength={254} value={draft.to} onChange={e => update({ to: e.target.value })} /></label><label>Subject<input maxLength={250} value={draft.subject} onChange={e => update({ subject: e.target.value })} /></label><label>Message<textarea rows={10} maxLength={30000} value={draft.body} onChange={e => update({ body: e.target.value })} /></label><label>Next-meeting link<input type="url" maxLength={2000} value={draft.bookingUrl} onChange={e => update({ bookingUrl: e.target.value })} /></label>
      <label className="check-row"><input type="checkbox" checked={draft.reviewed} onChange={e => { setDraft({ ...draft, reviewed: e.target.checked }); setDirty(true); }} /> I have reviewed the recipient, details and commitments.</label>
      <div className="workflow-toolbar"><button className="btn" disabled={busy} onClick={() => void run(async () => { await act({ type: 'follow-up', draft }); setDirty(false); setNotice('Draft saved on this device.'); })}>Save draft</button>
      <button className="btn" disabled={busy || !draft.reviewed} onClick={() => void run(async () => { await navigator.clipboard.writeText(followUpText(draft)); await act({ type: 'follow-up', draft }); setDirty(false); setNotice('Reviewed follow-up copied.'); })}>Copy reviewed follow-up</button>
      <button className="btn btn-primary" disabled={busy || !draft.reviewed || !draft.to} onClick={() => void run(async () => { const url = mailtoDraft(draft); await api.openUrl(url); await act({ type: 'follow-up', draft }); setDirty(false); setNotice('Opened your email app. Review and send there.'); })}>Open email draft</button></div>
      {window.clariprompt.followUps && bookingId && <button className="btn" disabled={busy || !draft.reviewed || !draft.to} onClick={() => void run(async () => {
        await act({ type: 'follow-up', draft });
        const result = await window.clariprompt.followUps!.queue({ callId, bookingId, to: draft.to, subject: draft.subject, body: followUpText(draft), approved: true });
        await act({ type: 'follow-up-delivery', delivery: { callId, status: result.status === 'sent' ? 'sent' : result.status === 'canceled' ? 'canceled' : result.status === 'failed' ? 'failed' : 'queued', attempts: 0, nextAt: Date.now(), error: '' } });
        setDirty(false); setNotice('Follow-up queued through ClariPrompt. Replies go to your account email. You can cancel before delivery starts.');
      })}>Queue reviewed email through ClariPrompt</button>}
    </section>
    <FollowUpDeliveryPanel state={state} onAction={act} callId={callId} />
  </div>;
}
