import { useEffect, useMemo, useState } from 'react';
import { liveSignals, resolveContact, supportedSignals, type LiveSignal } from '@clariprompt/shared/intelligence';
import { emptyWorkflow, type WorkflowAction, type WorkflowState } from '@clariprompt/shared/workflow';
import type { LiveNotes, TranscriptLineView } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import { Alert, confirmLeave, useUnsavedChanges } from './ui';

export function LiveIntelligence({ counterpart, profileId, lines, notes, running }: { counterpart: string; profileId: string | null; lines: TranscriptLineView[]; notes: LiveNotes | null; running: boolean }) {
  const api = window.clariprompt.workflow!;
  const [state, setState] = useState<WorkflowState>(emptyWorkflow), [error, setError] = useState('');
  const [preference, setPreference] = useState(''), [editing, setEditing] = useState(false), [busy, setBusy] = useState(false);
  useUnsavedChanges(editing && !!preference.trim());
  useEffect(() => {
    let active = true;
    const refresh = () => api.get().then(s => { if (active) setState(s); }).catch(e => active && setError(cleanError(e)));
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [counterpart, profileId, running]);
  const signals = useMemo(() => {
    const semantic: LiveSignal[] = supportedSignals(notes?.signals, lines).map(s => ({ ...s, id: `ai:${s.kind}:${s.evidence}:${s.text}`.slice(0, 600), source: 'AI · transcript evidence' }));
    return [...liveSignals(state, counterpart, profileId, lines), ...semantic].filter(s => !state.intelligence.dismissed.includes(s.id)).slice(-8);
  }, [state, counterpart, profileId, lines, notes]);
  async function act(a: WorkflowAction) { setError(''); setBusy(true); try { setState(await api.act(a)); return true; } catch (e) { setError(cleanError(e)); return false; } finally { setBusy(false); } }
  const contactId = resolveContact(state, counterpart)?.id ?? null;
  // Nothing to flag yet: stay out of the way (preferences can be added any time in Memory).
  if (!signals.length && !editing && !error) return null;
  return <section lang="en" className="card stack live-intelligence" aria-label="Professional assistance"><div className="workflow-toolbar"><h3>Professional assistance</h3><span className="tiny muted">Checks what is said against your saved prices, policies and promises</span><button className="btn btn-sm" onClick={() => { if (!editing || confirmLeave()) setEditing(v => !v); }}>Teach a preference</button></div>
    {error && <Alert>{error}</Alert>}
    {!signals.length && <p className="small muted">Nothing to flag right now. Warnings about prices, policies or promises appear here and in suggested replies.</p>}
    <div className="intelligence-signals" aria-live="polite" aria-relevant="additions">{signals.map(s => <article className={`intelligence-signal signal-${s.kind}`} key={s.id}><div className="workflow-toolbar"><strong>{({ contradiction: 'Possible contradiction', negotiation: 'Negotiation check', opportunity: 'Possible opportunity', commitment: 'Commitment' })[s.kind]}</strong><span className="tiny muted">{s.source}</span></div><p>{s.text}</p><blockquote>{s.evidence}</blockquote>{s.suggestion && <p><strong>Next step:</strong> {s.suggestion}</p>}<div className="workflow-toolbar">{(s.kind === 'opportunity' || s.kind === 'commitment') && <button className="btn btn-sm" disabled={busy || state.tasks.some(t => t.source === 'signal:' + s.id)} onClick={() => void act({ type: 'task', task: { id: crypto.randomUUID(), title: (s.suggestion || s.text).slice(0, 1000), owner: 'Me', due: '', done: false, callId: null, contactId, source: 'signal:' + s.id } })}>{state.tasks.some(t => t.source === 'signal:' + s.id) ? 'Task added' : 'Create task'}</button>}<button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void act({ type: 'dismiss-signal', id: s.id })}>Dismiss</button></div></article>)}</div>
    {editing && <form className="stack" onSubmit={e => { e.preventDefault(); void act({ type: 'memory-fact', fact: { id: crypto.randomUUID(), contactId, profileId, kind: 'preference', label: 'Assistance preference', value: preference, status: 'confirmed', callId: null, updatedAt: Date.now() } }).then(ok => { if (ok) { setPreference(''); setEditing(false); } }); }}><label>What should the assistant remember for future calls?<textarea required maxLength={2000} rows={3} value={preference} onChange={e => setPreference(e.target.value)} placeholder="Keep replies brief. Ask about budget before proposing a package." /></label><p className="tiny muted">Applies to this profile{contactId ? ' and client' : ''}, starting with your next call.</p><div className="workflow-toolbar"><button className="btn btn-primary btn-sm" disabled={busy}>Save preference</button><button type="button" className="btn btn-sm" onClick={() => { if (confirmLeave()) setEditing(false); }}>Cancel</button></div></form>}
  </section>;
}
