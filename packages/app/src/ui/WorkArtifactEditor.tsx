import { useEffect, useRef, useState } from 'react';
import type { WorkArtifact } from '@clariprompt/shared/workspace';
import { artifactMailto } from '@clariprompt/shared/workspace-export';
import type { z } from 'zod';
import type { WorkflowAction, WorkflowState } from '@clariprompt/shared/workflow';
import { cleanError } from '../liveState';
import { Alert, useUnsavedChanges, askConfirm } from './ui';
export function WorkArtifactEditor({ initial, state, onAction, onClose, onSource }: { initial: z.infer<typeof WorkArtifact>; state: WorkflowState; onAction: (a: WorkflowAction) => Promise<unknown>; onClose: () => void; onSource: (id: string) => void }) {
  const [value, setValue] = useState(initial), [dirty, setDirty] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  useUnsavedChanges(dirty);
  const exitDialog = useRef<HTMLDialogElement>(null);
  const exitOpener = useRef<HTMLElement | null>(null);
  function closePrompt() { exitDialog.current?.close(); exitOpener.current?.focus(); }
  function requestClose() {
    if (!dirty) { onClose(); return; }
    exitOpener.current = document.activeElement as HTMLElement;
    exitDialog.current?.showModal();
  }
  const current = state.workspace.artifacts.find(a => a.id === initial.id);
  useEffect(() => { if (current?.stale) setValue(v => ({ ...v, stale: true, reviewed: false, revision: current.revision, citations: current.citations })); }, [current?.revision, current?.stale]);
  function patch(p: Partial<typeof value>) { setValue(v => ({ ...v, ...p, reviewed: false })); setDirty(true); }
  async function save() {
    const next = { ...value, updatedAt: Date.now() }, result = await onAction({ type: 'work-artifact', artifact: next, expectedRevision: value.revision });
    const saved = (result as WorkflowState | undefined)?.workspace?.artifacts.find(a => a.id === next.id) || { ...next, revision: next.revision + 1 };
    setValue(saved); setDirty(false); return saved;
  }
  async function run(work: () => Promise<void>) { setError(''); setNotice(''); setBusy(true); try { await work(); } catch (e) { setError(cleanError(e)); } finally { setBusy(false); } }
  return <section className="card stack work-artifact-editor" aria-busy={busy}><fieldset disabled={busy} className="editor-fields"><div className="workflow-toolbar"><h2>{value.kind === 'brief' ? 'Preparation brief' : 'Work draft'}</h2><button className="btn btn-sm" disabled={busy} onClick={requestClose}>Close editor</button></div>{error && <Alert>{error}</Alert>}{notice && <p role="status">{notice}</p>}{value.stale && <Alert kind="warn">A supporting source changed or was removed. Review this draft again before use.</Alert>}
    <label>Title / email subject<input required maxLength={250} value={value.title} onChange={e => patch({ title: e.target.value })} /></label><label>Client<select value={value.clientId || ''} onChange={e => patch({ clientId: e.target.value || null })}><option value="">Unassigned</option>{state.workspace.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {value.kind === 'email' && <label>Recipient<input type="email" maxLength={254} value={value.to} onChange={e => patch({ to: e.target.value })} /></label>}
    <label>Draft text<textarea rows={16} maxLength={30000} value={value.body} onChange={e => patch({ body: e.target.value })} /></label>
    <details><summary>Internal sources — excluded from exported files</summary>{value.citations.map((c, i) => <blockquote key={i} className="work-evidence"><p>{c.quote}</p><button className="text-button" onClick={() => onSource(c.id)}>{c.title}</button></blockquote>)}</details>
    <label className="check-row"><input type="checkbox" checked={value.reviewed} onChange={e => { setValue({ ...value, reviewed: e.target.checked, stale: e.target.checked ? false : value.stale }); setDirty(true); }} />I reviewed the content, prices, dates, recipient and commitments.</label>
    <div className="workflow-toolbar"><button className="btn btn-primary" disabled={busy || !value.title.trim()} onClick={() => void run(async () => { await save(); setNotice('Draft saved on this device.'); })}>Save draft</button><button className="btn" disabled={busy || !value.title.trim()} onClick={() => void run(async () => { const next = await save(); await window.clariprompt.workspace!.exportArtifact({ id: next.id, format: 'markdown' }); })}>Export Markdown</button>{value.kind === 'email' && <><button className="btn" disabled={busy || !value.reviewed || !value.to || value.stale} onClick={() => void run(async () => { const next = await save(); await window.clariprompt.workspace!.exportArtifact({ id: next.id, format: 'email' }); })}>Export reviewed email draft</button><button className="btn" disabled={busy || !value.reviewed || !value.to || value.stale} onClick={() => void run(async () => { const next = await save(); await window.clariprompt.workflow!.openUrl(artifactMailto(next)); })}>Open in email app</button></>}<button className="btn btn-danger-ghost" disabled={busy} onClick={() => { void askConfirm('Delete this saved draft?').then((ok) => { if (ok) void run(async () => { await onAction({ type: 'work-artifact-remove', id: value.id }); setDirty(false); onClose(); }); }); }}>Delete draft</button></div>
  </fieldset><dialog ref={exitDialog} className="modal" aria-labelledby="draft-exit-title" onCancel={e => { e.preventDefault(); if (!busy) closePrompt(); }}><h2 id="draft-exit-title">Save your changes?</h2><p>Your draft has unsaved changes.</p>{error && <Alert>{error}</Alert>}<div className="row wrap"><button className="btn btn-primary" disabled={busy || !value.title.trim()} onClick={() => void run(async () => { await save(); closePrompt(); onClose(); })}>Save and close</button><button className="btn btn-danger-ghost" disabled={busy} onClick={() => { setDirty(false); closePrompt(); onClose(); }}>Discard changes</button><button className="btn" disabled={busy} onClick={closePrompt}>Keep editing</button></div></dialog></section>;
}
