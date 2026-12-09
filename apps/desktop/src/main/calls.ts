import { callSearchText } from '@clariprompt/shared/call-search';
/** Call history in SQLite: transcript, suggestions, notes and summary for every finished call. */
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import type { Mode } from '@clariprompt/shared/modes';
import type { CallDetail, CallListItem, CallListOptions, CallPatch, CallSummary, LiveNotes, Source } from '@clariprompt/shared/types';
import { buildMemory, normalizeCounterpart } from '@clariprompt/shared/memory';
import { LIMITS } from '@clariprompt/shared/api';
import { counterpartKeys, professionalContext, resolveContact } from '@clariprompt/shared/intelligence';
import { getWorkflow, actWorkflow } from './workflow';
import { getDb } from './db';
import { forgetWorkflowCall, WorkflowSchema } from '@clariprompt/shared/workflow';
import { savedIntakeSession } from './intake-store';

type Row = Record<string, unknown>;
type Line = { source: Source; text: string; at: number; speaker?: number };

const parse = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export const searchText = callSearchText;

/** What the History list shows of a transcript, kept in columns so the list never parses whole calls. */
export function previewOf(transcript: Line[]): { lineCount: number; preview: string } {
  const firstThem = transcript.find((l) => l.source === 'them') ?? transcript[0];
  return { lineCount: transcript.length, preview: firstThem ? firstThem.text.slice(0, 120) : '' };
}

function toListItem(r: Row): CallListItem {
  const { lineCount, preview } =
    r.line_count != null && r.preview != null
      ? { lineCount: Number(r.line_count), preview: String(r.preview) }
      : previewOf(parse<Line[]>(r.transcript, []));
  return {
    id: String(r.id),
    startedAt: Number(r.started_at),
    endedAt: Number(r.ended_at),
    title: String(r.title),
    context: String(r.context),
    profileId: r.profile_id == null ? null : String(r.profile_id),
    profileName: r.profile_name == null ? null : String(r.profile_name),
    mode: (r.mode as Mode | null) ?? null,
    hasSummary: r.summary != null || Number(r.has_summary) === 1,
    lineCount,
    preview,
    counterpart: typeof r.counterpart === 'string' ? r.counterpart : '',
  };
}

export function saveCall(c: {
  id?: string;
  startedAt: number;
  endedAt: number;
  profileId: string | null;
  profileName: string | null;
  mode: Mode | null;
  context: string;
  counterpart?: string;
  transcript: Line[];
  suggestions: { at: number; text: string }[];
  notes: LiveNotes | null;
  file: string | null;
}, directory?: string): string {
  const id = c.id ?? randomUUID();
  const title = c.context.trim() || (c.profileName ? `${c.profileName} call` : 'Call');
  const { lineCount, preview } = previewOf(c.transcript);
  // Saved again after a summary or a rename (final notes): keep those words searchable.
  const old = getDb(directory).prepare('SELECT title, summary, counterpart FROM calls WHERE id = ?').get(id) as Row | undefined;
  const search = searchText({
    ...c,
    title: old ? String(old.title) : title,
    counterpart: old ? String(old.counterpart ?? '') : c.counterpart,
    summary: old ? parse<CallSummary | null>(old.summary, null) : null,
  });
  getDb(directory)
    .prepare(
      `INSERT INTO calls (id, started_at, ended_at, profile_id, profile_name, mode, context, title,
                          transcript, suggestions, notes, search_text, file, counterpart, line_count, preview)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET ended_at=excluded.ended_at, transcript=excluded.transcript,
         suggestions=excluded.suggestions, notes=excluded.notes, file=excluded.file,
         line_count=excluded.line_count, preview=excluded.preview,
         search_text=excluded.search_text`,
    )
    .run(
      id,
      c.startedAt,
      c.endedAt,
      c.profileId,
      c.profileName,
      c.mode,
      c.context,
      title,
      JSON.stringify(c.transcript),
      JSON.stringify(c.suggestions),
      c.notes ? JSON.stringify(c.notes) : null,
      search,
      c.file,
      (c.counterpart ?? '').trim().slice(0, 120),
      lineCount,
      preview,
    );
  return id;
}

/** Rename a call or change who it was with. The search text follows. */
export function updateCall(id: string, patch: CallPatch, directory?: string): CallDetail {
  const call = getCall(id, directory);
  const title = typeof patch.title === 'string' ? patch.title.trim().slice(0, 200) || call.title : call.title;
  const counterpart = typeof patch.counterpart === 'string' ? patch.counterpart.trim().slice(0, 120) : call.counterpart;
  getDb(directory)
    .prepare('UPDATE calls SET title = ?, counterpart = ?, search_text = ? WHERE id = ?')
    .run(title, counterpart, searchText({ ...call, title, counterpart }), id);
  return getCall(id, directory);
}

/** Calls that started before `before` (epoch ms), except `keep`. Returns how many were removed. */
export function deleteCallsBefore(before: number, keep: string | null, directory?: string): number {
  const rows = getDb(directory)
    .prepare('SELECT id FROM calls WHERE started_at < ? AND id IS NOT ?')
    .all(before, keep) as Row[];
  for (const r of rows) deleteCall(String(r.id), directory);
  return rows.length;
}

/** People and companies of earlier calls, most recent first, without duplicates. */
export function listCounterparts(limit = 50): string[] {
  const rows = getDb()
    .prepare("SELECT counterpart FROM calls WHERE counterpart <> '' ORDER BY started_at DESC LIMIT 500")
    .all() as Row[];
  const seen = new Map<string, string>();
  for (const r of rows) {
    const name = String(r.counterpart);
    const key = normalizeCounterpart(name);
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()].slice(0, limit);
}

/** A brief of the most recent calls with this person or company, for live answers ('' when there are none). */
export function memoryFor(counterpart: string, directory?: string, profileId: string | null = null): string {
  const guard = profileId ? savedIntakeSession(profileId) : undefined;
  if (guard?.quarantined) return '';
  const key = normalizeCounterpart(counterpart);
  const workflow = getWorkflow(), contact = resolveContact(workflow, counterpart);
  const keys = new Set(counterpartKeys(workflow, counterpart));
  const linked = new Set(workflow.links.filter(l => contact && l.contactId === contact.id).map(l => l.callId));
  const rows = getDb(directory)
    .prepare("SELECT id, started_at, title, summary, notes, counterpart FROM calls ORDER BY started_at DESC")
    .all() as Row[];
  const calls = rows
    .filter((r) => ((!guard?.historyRestricted || Number(r.started_at) > guard.historyCutoffAt) && ((!!key && keys.has(normalizeCounterpart(String(r.counterpart)))) || linked.has(String(r.id)))))
    .slice(0, 6)
    .map((r) => ({
      startedAt: Number(r.started_at),
      title: String(r.title),
      summary: parse<CallSummary | null>(r.summary, null),
      notes: parse<LiveNotes | null>(r.notes, null),
    }));
  const context = professionalContext(workflow, counterpart, profileId, 4500);
  return [context, buildMemory(calls, LIMITS.memoryChars - context.length - 2)].filter(Boolean).join('\n\n');
}

export function setCallSummary(id: string, summary: CallSummary): void {
  const call = getCall(id);
  getDb()
    .prepare('UPDATE calls SET summary = ?, title = ?, search_text = ? WHERE id = ?')
    .run(JSON.stringify(summary), summary.title, searchText({ ...call, title: summary.title, summary }), id);
  actWorkflow({ type: 'learn-call', callId: id, profileId: call.profileId, counterpart: call.counterpart, at: call.endedAt, summary });
}

// The list reads small columns only; the transcript is read only for old rows without a preview yet.
const LIST_COLUMNS = `id, started_at, ended_at, title, context, profile_id, profile_name, mode, counterpart, line_count, preview,
  summary IS NOT NULL AS has_summary, CASE WHEN line_count IS NULL OR preview IS NULL THEN transcript END AS transcript`;

/** Newest first. `query` matches title, context, transcript and summary (case-insensitive). */
export function listCalls(query = '', o: CallListOptions = {}): CallListItem[] {
  const q = query.trim().toLowerCase();
  const limit = Math.min(500, Math.max(1, Math.floor(o.limit ?? 100)));
  const offset = Math.max(0, Math.floor(o.offset ?? 0));
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (q) {
    where.push("search_text LIKE ? ESCAPE '\\'");
    args.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  }
  if (o.profileId === 'none') where.push('profile_id IS NULL');
  else if (o.profileId) {
    where.push('profile_id = ?');
    args.push(o.profileId);
  }
  const rows = getDb()
    .prepare(`SELECT ${LIST_COLUMNS} FROM calls ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, offset);
  return (rows as Row[]).map(toListItem);
}

export function getCall(id: string, directory?: string): CallDetail {
  const r = getDb(directory).prepare('SELECT * FROM calls WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw new Error('Call not found.');
  const profileExists =
    r.profile_id != null && !!getDb(directory).prepare('SELECT 1 FROM profiles WHERE id = ?').get(String(r.profile_id));
  return {
    ...toListItem(r),
    transcript: parse<Line[]>(r.transcript, []),
    suggestions: parse(r.suggestions, []),
    notes: parse<LiveNotes | null>(r.notes, null),
    summary: parse<CallSummary | null>(r.summary, null),
    file: r.file == null ? null : String(r.file),
    profileExists,
  };
}

/** Deletes the call and its Markdown transcript file. */
export function deleteCall(id: string, directory?: string): void {
  const call = getCall(id, directory);
  const db = getDb(directory);
  if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='local_workflow'").get()) {
    const row = db.prepare('SELECT value FROM local_workflow WHERE id=1').get() as { value: string } | undefined;
    if (row) db.prepare('UPDATE local_workflow SET value=? WHERE id=1').run(JSON.stringify(forgetWorkflowCall(WorkflowSchema.parse(JSON.parse(row.value)), id)));
  }
  getDb(directory).prepare('DELETE FROM calls WHERE id = ?').run(id);
  if (call.file && existsSync(call.file)) rmSync(call.file, { force: true });
}
