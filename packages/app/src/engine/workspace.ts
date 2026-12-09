import { z } from 'zod';
import { CalendarEvents } from '@clariprompt/shared/calendars';
import { WorkAssistInput, WorkAssistResult, WorkConnections, WorkReadRequest, WorkReadResult, WorkSearchRequest, WorkSearchResult, WorkProvider, dailyBriefing, searchTerms, searchWork, sourceExcerpt, workRecords, type BriefingItem, type WorkRecord, type WorkSourcesApi } from '@clariprompt/shared/workspace';
import type { AppSettings, CallDetail, CallListItem, CallListOptions } from '@clariprompt/shared/types';
import type { WorkflowAction, WorkflowState } from '@clariprompt/shared/workflow';
import { request } from './http';

export const WorkspaceQuery = z.object({ query: z.string().max(2000).default(''), clientId: z.string().max(300).nullable().default(null) });
export const WorkspaceAssist = WorkspaceQuery.extend({ operation: WorkAssistInput.shape.operation, question: z.string().trim().min(1).max(2000), sourceIds: z.array(z.string().max(300)).max(30).optional() });
export const WorkspaceImport = WorkReadRequest.extend({ clientId: z.string().max(300).nullable() });
export const WorkspaceExport = z.object({ id: z.uuid(), format: z.enum(['markdown', 'email']).default('markdown') });
export interface ProfessionalWorkspaceApi {
  sources: WorkSourcesApi;
  records(input?: z.input<typeof WorkspaceQuery>): Promise<WorkRecord[]>;
  briefing(): Promise<{ items: BriefingItem[]; records: WorkRecord[]; at: number; zone: string; errors: string[] }>;
  assist(input: z.input<typeof WorkspaceAssist>): Promise<{ result: WorkAssistResult; sources: WorkRecord[] }>;
  importRemote(input: z.infer<typeof WorkspaceImport>): Promise<WorkflowState>;
  refreshSource(id: string): Promise<WorkflowState>;
  syncSources(): Promise<{ checked: number; errors: string[] }>;
  exportArtifact(input: z.input<typeof WorkspaceExport>): Promise<boolean>;
}
export function createProfessionalWorkspace(h: {
  get(): Promise<WorkflowState>; act(action: WorkflowAction): Promise<WorkflowState>;
  listCalls(query: string, options: CallListOptions): Promise<CallListItem[]>; getCall(id: string): Promise<CallDetail>;
  settings(): Promise<AppSettings>; connect(provider: z.infer<typeof WorkProvider>): Promise<void>;
  exportArtifact(input: z.infer<typeof WorkspaceExport>): Promise<boolean>; valid?(): boolean;
}): ProfessionalWorkspaceApi {
  const assertValid = () => { if (h.valid && !h.valid()) throw Error('Your account changed. Reload ClariPrompt.'); };
  let syncing = false;
  const readRemote = async (input: z.infer<typeof WorkReadRequest>) => WorkReadResult.parse(await request('/v1/account/work-sources/read', { auth: true, method: 'POST', body: WorkReadRequest.parse(input), timeoutMs: 60000 }));
  const api: ProfessionalWorkspaceApi = {
    sources: {
      status: async () => WorkConnections.parse(await request('/v1/account/work-sources', { auth: true })),
      connect: h.connect,
      disconnect: async id => { await request('/v1/account/work-sources/' + z.uuid().parse(id), { auth: true, method: 'DELETE' }); },
      search: async input => WorkSearchResult.parse(await request('/v1/account/work-sources/search', { auth: true, method: 'POST', body: WorkSearchRequest.parse(input), timeoutMs: 60000 })),
      read: readRemote,
    },
    async records(raw = {}) {
      const input = WorkspaceQuery.parse(raw), state = await h.get(); assertValid();
      if (input.clientId && !state.workspace.clients.some(c => c.id === input.clientId)) throw Error('This client no longer exists.');
      const contacts = state.workspace.clients.find(c => c.id === input.clientId)?.contactIds || [];
      const linked = new Set(state.links.filter(l => l.contactId && contacts.includes(l.contactId)).map(l => l.callId));
      const groups = await Promise.all([h.listCalls('', { limit: 60 }), ...searchTerms(input.query).slice(0, 4).map(query => h.listCalls(query, { limit: 80 }))]); assertValid();
      const hits = groups.slice(1).flat().filter(c => !input.clientId || linked.has(c.id) || state.contacts.some(v => contacts.includes(v.id) && v.email && v.email.toLowerCase() === c.counterpart.toLowerCase()));
      const ids = [...new Set([...hits.map(c => c.id), ...(input.clientId ? [...linked].reverse() : []), ...groups[0].map(c => c.id)])].slice(0, 100);
      const calls = await Promise.all(ids.map(id => h.getCall(id).catch(() => null))); assertValid();
      const all = workRecords(state, calls.filter((c): c is CallDetail => !!c));
      return input.clientId ? all.filter(r => r.clientId === input.clientId || (!r.clientId && !r.contactId && (r.kind === 'policy' || r.kind === 'memory'))) : all;
    },
    async briefing() {
      const state = await h.get(), now = Date.now(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const errors: string[] = [], meetings = [...state.meetings];
      try {
        const data = CalendarEvents.parse(await request('/v1/account/calendar-events?' + new URLSearchParams({ from: String(now - 86400000), to: String(now + 2 * 86400000) }), { auth: true, timeoutMs: 45000 }));
        for (const m of data.events) { const index = meetings.findIndex(v => v.id === m.id); if (index < 0) meetings.push(m); else meetings[index] = m; }
        if (data.errors.length) errors.push('Some connected calendars could not be refreshed.');
      } catch { errors.push('Calendar refresh failed. Showing saved bookings and imported work only.'); }
      assertValid();
      const records = workRecords(state, [], meetings);
      return { items: dailyBriefing(state, meetings, now, zone), records, at: now, zone, errors };
    },
    async assist(raw) {
      const input = WorkspaceAssist.parse(raw), records = await api.records({ query: input.question, clientId: input.clientId }); assertValid();
      const ranked = searchWork(records, input.question, input.clientId, 30);
      const selected = input.sourceIds ? records.filter(r => input.sourceIds!.includes(r.id)) : [...new Map([...records.filter(r => r.kind === 'policy'), ...ranked, ...records.filter(r => r.kind === 'task'), ...[...records].sort((a, b) => b.at - a.at)].map(r => [r.id, r])).values()].slice(0, 30);
      if (!selected.length) throw Error('Add or select relevant sources before using AI assistance.');
      const sources = selected.map(r => ({ ...r, content: sourceExcerpt(r, input.question) })), settings = await h.settings(); assertValid();
      const body = WorkAssistInput.parse({ requestId: crypto.randomUUID(), tier: settings.tier, depth: settings.proDepth, operation: input.operation, question: input.question, sources: sources.map(r => ({ id: r.id, title: r.title, kind: r.kind, content: r.content, at: r.at })) });
      const result = WorkAssistResult.parse(await request('/v1/workspace/assist', { auth: true, method: 'POST', body, timeoutMs: 120000 })); assertValid();
      return { result, sources };
    },
    async importRemote(raw) {
      const input = WorkspaceImport.parse(raw), result = await readRemote(input); assertValid();
      return h.act({ type: 'work-import', connectionId: input.connectionId, group: input.kind + ':' + input.remoteId, items: result.items.map(s => ({ ...s, clientId: input.clientId, truncated: s.truncated || !result.complete })), complete: result.complete });
    },
    async refreshSource(id) {
      const s = await h.get(), source = s.workspace.sources.find(v => v.id === id); assertValid();
      if (!source?.connectionId) throw Error('This is a local document. Import its updated text or replace it manually.');
      const remoteId = source.kind === 'email' ? source.group.slice('email:'.length) : source.remoteId;
      const result = await readRemote({ connectionId: source.connectionId, kind: source.kind, remoteId }); assertValid();
      const current = await h.get(); assertValid();
      // Disconnect/forget during a fetch must not silently recreate a forgotten source.
      if (!current.workspace.sources.some(v => v.id === id)) throw Error('This source was forgotten while refreshing. Import it again if needed.');
      const groupClientId = current.workspace.sources.find(v => v.id === id)!.clientId;
      return h.act({ type: 'work-import', connectionId: source.connectionId, group: source.group, items: result.items.map(v => { const previous = current.workspace.sources.find(old => old.id === v.id); return { ...v, clientId: previous ? previous.clientId : groupClientId, truncated: v.truncated || !result.complete }; }), complete: result.complete });
    },
    async syncSources() {
      if (syncing) return { checked: 0, errors: [] };
      syncing = true;
      try {
        const state = await h.get(); assertValid();
        const groups = new Map<string, typeof state.workspace.sources[number]>();
        for (const s of [...state.workspace.sources].filter(v => v.connectionId).sort((a, b) => a.importedAt - b.importedAt)) if (!groups.has(s.connectionId + ':' + s.group)) groups.set(s.connectionId + ':' + s.group, s);
        const selected = [...groups.values()].slice(0, 10), results = await Promise.allSettled(selected.map(v => api.refreshSource(v.id))); assertValid();
        return { checked: selected.length, errors: results.some(r => r.status === 'rejected') ? ['Some selected email/document sources could not be refreshed. Review their imported timestamps and reconnect or refresh them in Email & documents.'] : [] };
      } finally { syncing = false; }
    },
    exportArtifact: raw => h.exportArtifact(WorkspaceExport.parse(raw)),
  };
  return api;
}
