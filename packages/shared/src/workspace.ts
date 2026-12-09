import { z } from 'zod';
import type { CallDetail } from './types';
import type { Meeting, WorkflowState } from './workflow';

const id = z.string().min(1).max(300), stamp = z.number().finite().nonnegative();
export const WorkProvider = z.enum(['google', 'microsoft']);
export type WorkProvider = z.infer<typeof WorkProvider>;
export const Evidence = z.object({ id, title: z.string().max(300), quote: z.string().min(1).max(2000), at: stamp });
export type Evidence = z.infer<typeof Evidence>;
export const WorkClient = z.object({ id, name: z.string().trim().min(1).max(120), contactIds: z.array(id).max(100), objectives: z.string().max(4000), notes: z.string().max(6000) });
export type WorkClient = z.infer<typeof WorkClient>;
export const WorkSource = z.object({
  id, kind: z.enum(['email', 'document']), title: z.string().min(1).max(300), content: z.string().max(100000),
  provider: z.enum(['google', 'microsoft', 'local']), connectionId: z.uuid().nullable(), remoteId: z.string().max(2000), group: z.string().max(2500),
  clientId: id.nullable(), url: z.string().max(3000).default(''), updatedAt: stamp, importedAt: stamp, truncated: z.boolean().default(false),
  from: z.string().max(320).default(''), to: z.array(z.string().max(320)).max(100).default([]),
  direction: z.enum(['incoming', 'outgoing', 'draft', 'none']).default('none'),
  history: z.array(z.object({ at: stamp, content: z.string().max(6000) })).max(3).default([]),
});
export type WorkSource = z.infer<typeof WorkSource>;
export const Commitment = z.object({
  id, title: z.string().trim().min(1).max(1000), owner: z.enum(['me', 'them']), contactId: id.nullable(), clientId: id.nullable(),
  due: z.union([z.literal(''), z.iso.date()]), status: z.enum(['proposed', 'open', 'in_progress', 'waiting', 'completed', 'dismissed']),
  evidence: z.array(Evidence).max(20), taskId: id.nullable(), threadSourceId: id.nullable(), createdAt: stamp, updatedAt: stamp,
  changes: z.array(z.object({ at: stamp, note: z.string().max(1000) })).max(50).default([]),
});
export type Commitment = z.infer<typeof Commitment>;
export const WorkArtifact = z.object({
  revision: z.number().int().nonnegative().default(0),
  id: z.uuid(), clientId: id.nullable(), kind: z.enum(['proposal', 'checklist', 'email', 'brief']), title: z.string().trim().min(1).max(250),
  body: z.string().max(30000), to: z.union([z.literal(''), z.email().max(254)]), reviewed: z.boolean(), stale: z.boolean().default(false),
  citations: z.array(Evidence).max(30), createdAt: stamp, updatedAt: stamp,
});
export type WorkArtifact = z.infer<typeof WorkArtifact>;
export const WorkspaceState = z.object({
  clients: z.array(WorkClient).max(1000).default([]), sources: z.array(WorkSource).max(2000).default([]),
  commitments: z.array(Commitment).max(20000).default([]), artifacts: z.array(WorkArtifact).max(5000).default([]),
});
export type WorkspaceState = z.infer<typeof WorkspaceState>;
export const emptyWorkspace = (): WorkspaceState => WorkspaceState.parse({});

export const WorkConnection = z.object({ id: z.uuid(), provider: WorkProvider, label: z.string().max(320), error: z.string().max(300) });
export const WorkConnections = z.object({ providers: z.array(z.object({ id: WorkProvider, configured: z.boolean() })), connections: z.array(WorkConnection).max(10), notice: z.string().max(300).optional() });
export type WorkConnections = z.infer<typeof WorkConnections>;
export const WorkSearchRequest = z.object({ connectionId: z.uuid(), kind: z.enum(['email', 'document']), query: z.string().trim().min(1).max(300), cursor: z.string().max(8000).optional() });
export const RemoteHit = z.object({ id: z.string().min(1).max(2000), title: z.string().max(300), preview: z.string().max(1000), at: stamp, url: z.string().max(3000), kind: z.enum(['email', 'document']) });
export const WorkSearchResult = z.object({ items: z.array(RemoteHit).max(25), cursor: z.string().max(8000).nullable() });
export const WorkReadRequest = z.object({ connectionId: z.uuid(), kind: z.enum(['email', 'document']), remoteId: z.string().min(1).max(2000) });
export const WorkReadResult = z.object({ items: z.array(WorkSource).max(50), complete: z.boolean() });
export interface WorkSourcesApi {
  status(): Promise<WorkConnections>; connect(provider: WorkProvider): Promise<void>; disconnect(id: string): Promise<void>;
  search(input: z.infer<typeof WorkSearchRequest>): Promise<z.infer<typeof WorkSearchResult>>;
  read(input: z.infer<typeof WorkReadRequest>): Promise<z.infer<typeof WorkReadResult>>;
}

export interface WorkRecord { id: string; kind: 'email' | 'document' | 'call' | 'meeting' | 'memory' | 'policy' | 'task' | 'commitment' | 'artifact' | 'delivery'; title: string; content: string; at: number; clientId: string | null; contactId: string | null; url?: string }
export const WorkAssistInput = z.object({
  requestId: z.uuid(), tier: z.enum(['fast', 'pro']).default('fast'), depth: z.enum(['thorough', 'balanced']).default('balanced'),
  operation: z.enum(['answer', 'prepare', 'proposal', 'checklist', 'email', 'commitments']), question: z.string().trim().min(1).max(2000),
  sources: z.array(z.object({ id, title: z.string().max(300), content: z.string().max(10000), kind: z.string().max(30), at: stamp })).min(1).max(30)
    .refine(s => new Set(s.map(v => v.id)).size === s.length, 'Duplicate sources.'),
});
export const WorkAssistResult = z.object({
  title: z.string().max(250), text: z.string().max(30000),
  citations: z.array(z.object({ sourceId: id, quote: z.string().min(1).max(2000) })).max(30),
  commitments: z.array(z.object({ title: z.string().min(1).max(1000), owner: z.enum(['me', 'them']), due: z.union([z.literal(''), z.iso.date()]), sourceId: id, quote: z.string().min(1).max(2000) })).max(20),
});
export type WorkAssistResult = z.infer<typeof WorkAssistResult>;
const normalized = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
export const validQuote = (text: string, quote: string) => !!quote.trim() && normalized(text).includes(normalized(quote));
export function groundWorkResult(result: WorkAssistResult, sources: z.infer<typeof WorkAssistInput>['sources']): WorkAssistResult {
  const supported = (c: { sourceId: string; quote: string }) => sources.some(s => s.id === c.sourceId && validQuote(s.content, c.quote));
  return { ...result, citations: result.citations.filter(supported), commitments: result.commitments.filter(supported).map(c => ({ ...c, due: c.due && c.quote.includes(c.due) ? c.due : '' })) };
}
export function clientForContact(s: WorkflowState, contactId: string | null) {
  const clients = contactId ? s.workspace.clients.filter(c => c.contactIds.includes(contactId)) : [];
  return clients.length === 1 ? clients[0].id : null;
}
export function workRecords(s: WorkflowState, calls: CallDetail[] = [], meetings: Meeting[] = []): WorkRecord[] {
  const result: WorkRecord[] = [];
  const blocked = new Set(Object.values(s.intelligence.sourceRestrictions).filter(v => v.blocked).map(v => v.referenceId));
  const guardedCalls = new Set(calls.filter(c => { const guard = c.profileId ? s.intelligence.profileGuards[c.profileId] : undefined; return guard?.quarantined || (guard?.historyRestricted && c.startedAt <= (guard.historyCutoffAt ?? Number.MAX_SAFE_INTEGER)); }).map(c => c.id));
  for (const v of s.workspace.sources) {
    if (blocked.has(v.id)) continue;
    result.push({ id: v.id, kind: v.kind, title: v.title, content: `${v.truncated ? 'PARTIAL SOURCE: some content or thread messages were omitted.\n' : ''}${v.kind === 'email' ? `From: ${v.from}\nTo: ${v.to.join(', ')}\nDirection: ${v.direction}\n` : ''}${v.content}`, at: v.updatedAt, clientId: v.clientId, contactId: null, url: v.url });
    for (const h of v.history) result.push({ id: `${v.id}:v:${h.at}`.slice(0, 300), kind: v.kind, title: `Earlier excerpt: ${v.title}`, content: h.content, at: h.at, clientId: v.clientId, contactId: null, url: v.url });
  }
  for (const call of calls) {
    if (guardedCalls.has(call.id)) continue;
    const contactId = s.links.find(l => l.callId === call.id)?.contactId ?? s.contacts.find(c => c.email && normalized(c.email) === normalized(call.counterpart))?.id ?? null;
    result.push({ id: 'call:' + call.id, kind: 'call', title: call.title, content: [call.summary ? `AI summary: ${call.summary.summary}\nDecisions: ${call.summary.decisions.join('; ')}\nMy actions: ${call.summary.myActions.join('; ')}\nTheir actions: ${call.summary.othersActions.join('; ')}` : call.notes?.summary || '', 'Transcript:', ...call.transcript.map(l => `${l.source === 'me' ? 'Me' : 'Them'}: ${l.text}`)].join('\n'), at: call.startedAt, contactId, clientId: clientForContact(s, contactId) });
  }
  for (const f of s.intelligence.facts.filter(f => f.status !== 'proposed' && f.processing !== 'local-only' && f.contextAllowed !== false && !s.intelligence.forgotten.includes(f.id) && (!f.profileId || (!s.intelligence.profileGuards[f.profileId]?.quarantined && !(s.intelligence.profileGuards[f.profileId]?.historyRestricted && f.callId && f.updatedAt <= (s.intelligence.profileGuards[f.profileId]?.historyCutoffAt ?? Number.MAX_SAFE_INTEGER)))))) result.push({ id: 'memory:' + f.id, kind: 'memory', title: f.label, content: f.value, at: f.updatedAt, contactId: f.contactId, clientId: clientForContact(s, f.contactId) });
  for (const p of s.intelligence.policies.filter(p => p.active !== false)) result.push({ id: 'policy:' + p.id, kind: 'policy', title: p.service + ' business policy', content: `${p.currency} per ${p.unit}; target ${p.target ?? 'unspecified'}; private minimum ${p.minimum ?? 'unspecified'}; max discount ${p.maxDiscount ?? 'unspecified'}%. Objectives: ${p.objectives}. Rules: ${p.rules}`, at: 0, contactId: p.contactId, clientId: clientForContact(s, p.contactId) });
  for (const t of s.tasks.filter(t => !t.callId || !guardedCalls.has(t.callId))) result.push({ id: 'task:' + t.id, kind: 'task', title: t.title, content: `${t.owner}: ${t.title}\nDue: ${t.due || 'unspecified'}\nStatus: ${t.done ? 'completed' : 'open'}`, at: 0, contactId: t.contactId, clientId: clientForContact(s, t.contactId) });
  for (const c of s.workspace.commitments.filter(c => !c.evidence.some(e => blocked.has(e.id) || (e.id.startsWith('call:') && guardedCalls.has(e.id.slice(5)))))) result.push({ id: 'commitment:' + c.id, kind: 'commitment', title: c.title, content: `Owner: ${c.owner}\nStatus: ${c.status}\nDue: ${c.due || 'unspecified'}\n${c.changes.map(v => new Date(v.at).toISOString() + ': ' + v.note).join('\n')}\nEvidence:\n${c.evidence.map(e => e.title + ': ' + e.quote).join('\n')}`, at: c.updatedAt, contactId: c.contactId, clientId: c.clientId });
  for (const a of s.workspace.artifacts.filter(a => !a.stale && !a.citations.some(c => blocked.has(c.id)))) result.push({ id: 'artifact:' + a.id, kind: 'artifact', title: a.title, content: `${a.reviewed ? 'Reviewed' : 'Unreviewed'} ${a.kind}:\n${a.body}`, at: a.updatedAt, contactId: null, clientId: a.clientId });
  for (const m of meetings) {
    const contact = s.contacts.find(c => c.email && m.attendees.some(a => normalized(a.email) === normalized(c.email)));
    result.push({ id: 'meeting:' + m.id, kind: 'meeting', title: m.title, content: `${new Date(m.startsAt).toISOString()}\n${m.attendees.map(a => a.name + ' <' + a.email + '>').join(', ')}\n${m.attendees.flatMap(a => a.answers.map(q => q.question + ': ' + q.answer)).join('\n')}`, at: m.startsAt, contactId: contact?.id || null, clientId: clientForContact(s, contact?.id || null), url: m.joinUrl });
  }
  for (const j of s.followUpDeliveries) {
    if (guardedCalls.has(j.callId)) continue;
    const d = s.followUps.find(d => d.callId === j.callId), contactId = s.links.find(l => l.callId === j.callId)?.contactId || null;
    if (d) result.push({ id: 'delivery:' + j.callId, kind: 'delivery', title: d.subject, content: `Follow-up delivery: ${j.status}\nTo: ${d.to}\n${d.body}`, at: j.nextAt, contactId, clientId: clientForContact(s, contactId) });
  }
  return result;
}
const stop = new Set('what why when where who how did do does have has had is are was were i we you they this that the a an to for of in on and or my our me client please prepare using from with about know'.split(' '));
export function searchTerms(query: string): string[] { return [...new Set((query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(t => !stop.has(t)))].slice(0, 10); }
export function searchWork(records: WorkRecord[], query: string, clientId: string | null = null, max = 30): WorkRecord[] {
  const terms = searchTerms(query);
  return records.filter(r => !clientId || r.clientId === clientId || (!r.clientId && !r.contactId && (r.kind === 'policy' || r.kind === 'memory'))).map(r => {
    const title = r.title.toLowerCase(), content = r.content.toLowerCase();
    const score = terms.reduce((n, t) => n + (title.includes(t) ? 5 : 0) + (content.includes(t) ? 1 : 0), 0);
    return { r, score };
  }).filter(v => !terms.length || v.score > 0).sort((a, b) => b.score - a.score || b.r.at - a.r.at).slice(0, max).map(v => v.r);
}
export function sourceExcerpt(record: WorkRecord, query: string, size = 10000) {
  const terms = searchTerms(query), lower = record.content.toLowerCase();
  const first = terms.map(t => lower.indexOf(t)).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, first - 800);
  return record.content.slice(start, start + size);
}
export function sourceEvidence(record: WorkRecord, quote: string): Evidence { return { id: record.id, title: record.title.slice(0, 300), quote: quote.slice(0, 2000), at: record.at }; }

export interface BriefingItem { id: string; category: 'meeting' | 'overdue' | 'reply' | 'waiting'; title: string; detail: string; sourceId: string; clientId: string | null }
export function dateInZone(at: number, zone: string) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map(p => [p.type, p.value])); return `${p.year}-${p.month}-${p.day}`; }
export function dailyBriefing(s: WorkflowState, meetings: Meeting[], now: number, zone: string): BriefingItem[] {
  const today = dateInZone(now, zone), result: BriefingItem[] = [];
  for (const m of meetings.filter(m => m.status === 'active' && dateInZone(m.startsAt, zone) === today && m.endsAt >= now).sort((a, b) => a.startsAt - b.startsAt)) {
    const contactId = s.contacts.find(c => c.email && m.attendees.some(a => normalized(a.email) === normalized(c.email)))?.id || null;
    result.push({ id: 'meeting:' + m.id, category: 'meeting', title: m.title, detail: new Date(m.startsAt).toLocaleTimeString(undefined, { timeZone: zone, hour: '2-digit', minute: '2-digit' }), sourceId: 'meeting:' + m.id, clientId: clientForContact(s, contactId) });
  }
  for (const t of s.tasks.filter(t => !t.done && t.due && t.due < today)) result.push({ id: 'task:' + t.id, category: 'overdue', title: t.title, detail: `${t.owner || 'Unassigned'} Â· Due ${t.due}`, sourceId: 'task:' + t.id, clientId: clientForContact(s, t.contactId) });
  for (const c of s.workspace.commitments.filter(c => !['proposed', 'completed', 'dismissed'].includes(c.status) && c.due && c.due < today && !c.taskId)) result.push({ id: c.id, category: 'overdue', title: c.title, detail: `Commitment due ${c.due}`, sourceId: c.evidence[0]?.id || '', clientId: c.clientId });
  const groups = new Map<string, WorkSource[]>();
  for (const m of s.workspace.sources.filter(m => m.kind === 'email' && m.direction !== 'draft')) { const key = m.connectionId + ':' + m.group; groups.set(key, [...(groups.get(key) || []), m]); }
  for (const messages of groups.values()) {
    messages.sort((a, b) => b.updatedAt - a.updatedAt); const last = messages[0];
    if (last.direction === 'incoming') result.push({ id: 'reply:' + last.id, category: 'reply', title: last.title, detail: 'Latest imported message is incoming; check whether a reply is needed. No later outgoing reply is present in this snapshot.', sourceId: last.id, clientId: last.clientId });
  }
  for (const c of s.workspace.commitments.filter(c => c.status === 'waiting')) result.push({ id: c.id, category: 'waiting', title: c.title, detail: commitmentProgress(s, c), sourceId: c.threadSourceId || c.evidence[0]?.id || '', clientId: c.clientId });
  return result;
}
export function commitmentProgress(s: WorkflowState, c: Commitment): string {
  if (c.status === 'completed') return 'Marked completed by you.';
  const message = s.workspace.sources.find(v => v.id === c.threadSourceId);
  if (message) {
    const thread = s.workspace.sources.filter(v => v.connectionId === message.connectionId && v.group === message.group && v.direction !== 'draft').sort((a, b) => a.updatedAt - b.updatedAt);
    const sent = thread.filter(v => v.direction === 'outgoing').at(-1), reply = thread.filter(v => v.direction === 'incoming' && !!sent && v.updatedAt > sent.updatedAt).at(-1);
    if (reply) return 'A later incoming reply is present. Review it before marking this commitment complete.';
    if (sent) return 'An outgoing message is present in the linked thread; waiting for a later imported reply.';
  }
  const callId = c.evidence.map(e => /^call:(.+)$/.exec(e.id)?.[1]).find(Boolean);
  const delivery = callId ? s.followUpDeliveries.find(j => j.callId === callId) : null;
  if (delivery) return `Related call follow-up: ${delivery.status}. Delivery alone does not prove this commitment is fulfilled.`;
  return c.status === 'proposed' ? 'Review this extracted commitment.' : 'No linked delivery or email evidence yet.';
}

export function invalidateWorkEvidence(w: WorkspaceState, id: string, remove = false) {
  const matches = (value: string) => value === id || (remove && value.startsWith(id + ':v:'));
  if (remove) w.commitments = w.commitments.filter(c => !(c.status === 'proposed' && c.evidence.length && c.evidence.every(e => matches(e.id)))).map(c => ({ ...c, evidence: c.evidence.filter(e => !matches(e.id)), threadSourceId: c.threadSourceId === id ? null : c.threadSourceId }));
  w.artifacts = w.artifacts.map(a => a.citations.some(e => matches(e.id)) ? { ...a, stale: true, reviewed: false, revision: a.revision + 1, updatedAt: Date.now(), citations: remove ? a.citations.filter(e => !matches(e.id)) : a.citations } : a);
}
export function forgetWorkSource(w: WorkspaceState, id: string) {
  w.sources = w.sources.filter(s => s.id !== id);
  invalidateWorkEvidence(w, id, true);
}
