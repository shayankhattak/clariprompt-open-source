import { z } from 'zod';
import { Commitment, WorkArtifact, WorkClient, WorkSource, forgetWorkSource, invalidateWorkEvidence, clientForContact, type WorkspaceState } from './workspace';
import type { WorkflowState } from './workflow';
const id = z.string().min(1).max(300);
export const WorkspaceAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('work-client'), client: WorkClient }), z.object({ type: z.literal('work-client-remove'), id }),
  z.object({ type: z.literal('work-import'), connectionId: z.uuid().nullable(), group: z.string().max(2500), items: z.array(WorkSource).max(50), complete: z.boolean() }),
  z.object({ type: z.literal('work-source-remove'), id }),
  z.object({ type: z.literal('work-group-remove'), connectionId: z.uuid().nullable(), group: z.string().max(2500) }),
  z.object({ type: z.literal('work-connection-forget'), connectionId: z.uuid() }),
  z.object({ type: z.literal('work-commitment'), commitment: Commitment, reason: z.string().max(1000).optional() }), z.object({ type: z.literal('work-commitment-remove'), id }),
  z.object({ type: z.literal('work-artifact'), artifact: WorkArtifact, expectedRevision: z.number().int().nonnegative().optional() }), z.object({ type: z.literal('work-artifact-remove'), id: z.uuid() }),
]);
export type WorkspaceAction = z.infer<typeof WorkspaceAction>;
const upsert = <T extends { id: string }>(items: T[], value: T) => [...items.filter(i => i.id !== value.id), value];
export function applyWorkspaceAction(s: WorkflowState, a: WorkspaceAction): void {
  const w = s.workspace;
  switch (a.type) {
    case 'work-client':
      if (new Set(a.client.contactIds).size !== a.client.contactIds.length || a.client.contactIds.some(id => !s.contacts.some(c => c.id === id))) throw Error('Choose existing contacts without duplicates.');
      w.clients = upsert(w.clients, a.client); break;
    case 'work-client-remove': {
      for (const source of w.sources.filter(v => v.clientId === a.id)) forgetWorkSource(w, source.id);
      w.clients = w.clients.filter(c => c.id !== a.id); w.commitments = w.commitments.filter(c => c.clientId !== a.id); w.artifacts = w.artifacts.filter(c => c.clientId !== a.id); break;
    }
    case 'work-import': {
      if (a.items.some(v => v.connectionId !== a.connectionId || v.group !== a.group || (v.clientId && !w.clients.some(c => c.id === v.clientId)))) throw Error('The imported source does not match this connection or client.');
      if (new Set(a.items.map(v => v.id)).size !== a.items.length) throw Error('Duplicate imported sources.');
      if (a.complete) for (const old of w.sources.filter(v => v.connectionId === a.connectionId && v.group === a.group && !a.items.some(n => n.id === v.id))) forgetWorkSource(w, old.id);
      for (const item of a.items) {
        const previous = w.sources.find(v => v.id === item.id);
        if (previous && (previous.connectionId !== item.connectionId || previous.group !== item.group)) throw Error('Source identity changed.');
        const changed = !!previous && previous.content !== item.content;
        const history = changed ? [...previous.history, { at: previous.updatedAt, content: previous.content.slice(0, 6000) }].slice(-3) : previous?.history || item.history;
        if (changed) invalidateWorkEvidence(w, item.id);
        w.sources = upsert(w.sources, { ...item, history });
      }
      break;
    }
    case 'work-source-remove': forgetWorkSource(w, a.id); break;
    case 'work-group-remove': for (const v of w.sources.filter(v => v.connectionId === a.connectionId && v.group === a.group)) forgetWorkSource(w, v.id); break;
    case 'work-connection-forget': for (const v of w.sources.filter(v => v.connectionId === a.connectionId)) forgetWorkSource(w, v.id); break;
    case 'work-commitment': {
      const c = a.commitment, old = w.commitments.find(v => v.id === c.id);
      if (c.clientId && !w.clients.some(v => v.id === c.clientId) || c.contactId && !s.contacts.some(v => v.id === c.contactId)) throw Error('This client or contact no longer exists.');
      if (c.threadSourceId && !w.sources.some(v => v.id === c.threadSourceId && v.kind === 'email' && (!c.clientId || v.clientId === c.clientId))) throw Error('Choose an imported email thread for this client.');
      const note = old ? [old.due !== c.due ? `Deadline changed from ${old.due || 'unspecified'} to ${c.due || 'unspecified'}.` : '', old.status !== c.status ? `Status changed from ${old.status} to ${c.status}.` : ''].filter(Boolean).join(' ') : 'Commitment added.';
      const explanation = [note, a.reason].filter(Boolean).join(' ');
      const next = { ...c, changes: explanation ? [...(old?.changes || []), { at: c.updatedAt, note: explanation }].slice(-50) : old?.changes || c.changes };
      if (next.owner === 'me' && next.status !== 'proposed' && next.status !== 'dismissed') {
        const taskId = next.taskId || 'commitment:' + next.id;
        const task = s.tasks.find(t => t.id === taskId);
        s.tasks = upsert(s.tasks, { id: taskId, title: next.title, owner: 'Me', due: next.due, done: next.status === 'completed', callId: task?.callId || null, contactId: next.contactId, source: task?.source || 'commitment:' + next.id });
        next.taskId = taskId;
      }
      w.commitments = upsert(w.commitments, next); break;
    }
    case 'work-commitment-remove': w.commitments = w.commitments.filter(v => v.id !== a.id); break;
    case 'work-artifact': {
      if (a.artifact.clientId && !w.clients.some(v => v.id === a.artifact.clientId)) throw Error('This client no longer exists.');
      const current = w.artifacts.find(v => v.id === a.artifact.id);
      if (current && a.expectedRevision !== undefined && current.revision !== a.expectedRevision) throw Error('This draft or its sources changed. Reopen the latest draft and review it before saving.');
      w.artifacts = upsert(w.artifacts, { ...a.artifact, revision: (current?.revision || 0) + 1 }); break;
    }
    case 'work-artifact-remove': w.artifacts = w.artifacts.filter(v => v.id !== a.id); break;
  }
}
const key = (v: string) => { let h = 2166136261; for (const c of v) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };
export function captureWorkCall(s: WorkflowState, c: { callId: string; counterpart: string; at: number; summary: { title: string; myActions: string[]; othersActions: string[] } }) {
  const contactId = s.links.find(l => l.callId === c.callId)?.contactId || s.contacts.find(v => v.email && v.email.toLowerCase() === c.counterpart.toLowerCase())?.id || null;
  for (const [owner, titles, prefix] of [['me', c.summary.myActions, 'mine:'], ['them', c.summary.othersActions, 'theirs:']] as const) for (const title of titles.slice(0, 30)) {
    const id = `call:${c.callId}:${owner}:${key(title)}`;
    if (s.workspace.commitments.some(v => v.id === id) || s.workspace.commitments.length >= 20000) continue;
    const task = s.tasks.find(t => t.callId === c.callId && t.source === prefix + title.slice(0, 1000));
    s.workspace.commitments.push({ id, title: title.slice(0, 1000), owner, contactId, clientId: clientForContact(s, contactId), due: task?.due || '', status: task ? task.done ? 'completed' : 'open' : 'proposed', evidence: [{ id: 'call:' + c.callId, title: ('AI summary: ' + c.summary.title).slice(0, 300), quote: title.slice(0, 2000), at: c.at }], taskId: task?.id || null, threadSourceId: null, createdAt: c.at, updatedAt: c.at, changes: [] });
  }
}
export function mergeWorkspace(current: WorkspaceState, incoming: WorkspaceState, contactIds: Map<string, string>): WorkspaceState {
  const merge = <T extends { id: string }>(a: T[], b: T[]) => [...a, ...b.filter(v => !a.some(x => x.id === v.id))];
  return { clients: merge(current.clients, incoming.clients.map(c => ({ ...c, contactIds: c.contactIds.map(id => contactIds.get(id) || id) }))), sources: merge(current.sources, incoming.sources), commitments: merge(current.commitments, incoming.commitments.map(c => ({ ...c, contactId: c.contactId ? contactIds.get(c.contactId) || c.contactId : null }))), artifacts: merge(current.artifacts, incoming.artifacts.map(a => ({ ...a, reviewed: false }))) };
}
