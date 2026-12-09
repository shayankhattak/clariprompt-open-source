/**
 * The account's local data as a whole: keeping calls only for a while, deleting everything, and backup files
 * (the same format as the browser app's, so a backup moves between the two).
 */
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { parseBackup } from '@clariprompt/shared/backup';
import type { AppSettings, CallSummary, LiveNotes } from '@clariprompt/shared/types';
import { deleteCallsBefore, previewOf, searchText } from './calls';
import { closeDb, getDb } from './db';
import { dataDir } from './paths';
import { getWorkflow, saveWorkflow } from './workflow';
import { mergeWorkflow } from '@clariprompt/shared/workflow';
import { allIntake, ensureIntakeTables, readIntake, writeIntake } from './intake-store';
import { IntakeCapacityError, legacyIntake, stageIntake, type IntakeBundle } from '@clariprompt/shared/intake';
import { reconcileIntakeMemory } from '@clariprompt/shared/intake-memory';

type Row = Record<string, unknown>;
const parse = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

/** Delete calls older than the chosen number of days (0 = keep everything). `keep` is a call still running. */
export function applyRetention(days: number, keep: string | null, directory = dataDir()): number {
  if (!days || days <= 0 || !existsSync(path.join(directory, 'clariprompt.db'))) return 0;
  return deleteCallsBefore(Date.now() - days * 86_400_000, keep, directory);
}

/** Remove this account's folder: profiles, notes, calls, transcripts, voice style and integrations. */
export function deleteAccountData(directory = dataDir()): void {
  const deviceRoot = path.resolve(app.getPath('userData'));
  const root = path.join(deviceRoot, 'accounts');
  const target = path.resolve(directory);
  // Only ever an account folder inside ClariPrompt's own data folder.
  if (target !== path.join(deviceRoot, 'local') && (path.dirname(target) !== root || !/^[a-f0-9]{64}$/.test(path.basename(target)))) throw new Error('Unexpected data folder.');
  closeDb();
  rmSync(target, { recursive: true, force: true });
}

const PORTABLE = ['tier', 'proDepth', 'answerStyle', 'voiceProfile', 'webSearch', 'liveNotes', 'panelMode', 'language', 'translateTo', 'writeIn', 'uiLanguage', 'prefetchAnswers', 'autoSuggest'] as const;

export function exportBackup(settings: AppSettings): object {
  const db = getDb();
  const profiles = (db.prepare('SELECT * FROM profiles ORDER BY created_at').all() as Row[]).map((r) => ({
    id: String(r.id), name: String(r.name), mode: String(r.mode), brain: String(r.brain),
    conflicts: parse<string[]>(r.conflicts, []), gaps: parse<string[]>(r.gaps, []),
    organizedAt: r.organized_at == null ? null : Number(r.organized_at), createdAt: Number(r.created_at),
  }));
  const documents = (db.prepare('SELECT * FROM documents ORDER BY created_at').all() as Row[]).map((r) => ({
    id: String(r.id), slot: r.slot == null ? null : String(r.slot), kind: r.kind === 'pdf' ? 'pdf' : 'text', title: String(r.title), content: String(r.content),
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
  }));
  const notes = (db.prepare('SELECT * FROM notes ORDER BY id').all() as Row[]).map((r) => ({
    id: Number(r.id), profileId: String(r.profile_id), kind: r.kind === 'pdf' ? 'pdf' : 'text', title: String(r.title),
    content: String(r.content), organized: Number(r.organized) === 1, createdAt: Number(r.created_at),
    documentId: r.document_id == null ? null : String(r.document_id),
  }));
  const calls = (db.prepare('SELECT * FROM calls ORDER BY started_at').all() as Row[]).map((r) => ({
    id: String(r.id), startedAt: Number(r.started_at), endedAt: Number(r.ended_at),
    profileId: r.profile_id == null ? null : String(r.profile_id), profileName: r.profile_name == null ? null : String(r.profile_name),
    mode: r.mode == null ? null : String(r.mode), context: String(r.context), counterpart: String(r.counterpart ?? ''), title: String(r.title),
    summary: parse<CallSummary | null>(r.summary, null), notes: parse<LiveNotes | null>(r.notes, null),
    transcript: parse(r.transcript, []), suggestions: parse(r.suggestions, []),
    file: null, // a path on this PC means nothing elsewhere
  }));
  return {
    app: 'clariprompt', version: 2, exportedAt: Date.now(), profiles, documents, notes, calls,
    capabilities: ['profile-intake-v1'], intake: allIntake(),
    settings: Object.fromEntries(PORTABLE.map((k) => [k, settings[k]])),
    workflow: getWorkflow(),
  };
}

/** Adds what is missing; never overwrites or deletes anything already here. */
export function importBackup(value: unknown): { profiles: number; notes: number; calls: number; intakeSkipped: string[] } {
  const b = parseBackup(value);
  ensureIntakeTables();
  const db = getDb();
  const added = { profiles: 0, notes: 0, calls: 0 }; const intakeSkipped: string[] = [];
  db.exec('BEGIN');
  try {
    const previous = new Map<string, IntakeBundle>();
    for (const p of b.profiles) if (db.prepare('SELECT 1 FROM profiles WHERE id=?').get(p.id)) previous.set(p.id, readIntake(p.id));
    const hasProfile = db.prepare('SELECT 1 FROM profiles WHERE id = ?');
    const addProfile = db.prepare('INSERT INTO profiles (id, name, mode, brain, conflicts, gaps, organized_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of b.profiles) {
      if (hasProfile.get(p.id)) continue;
      addProfile.run(p.id, p.name.slice(0, 80), p.mode, p.brain, JSON.stringify(p.conflicts), JSON.stringify(p.gaps), p.organizedAt, p.createdAt);
      added.profiles++;
    }
    // My info items first, so imported notes can stay linked to them.
    const hasDocument = db.prepare('SELECT 1 FROM documents WHERE id = ?');
    const addDocument = db.prepare('INSERT INTO documents (id, slot, kind, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const d of b.documents) {
      if (hasDocument.get(d.id)) continue;
      addDocument.run(d.id, d.slot, d.kind, d.title.slice(0, 120), d.content, d.createdAt, d.updatedAt);
    }
    const have = new Set((db.prepare('SELECT profile_id, created_at, title FROM notes').all() as Row[]).map((n) => `${n.profile_id}|${n.created_at}|${n.title}`));
    const addNote = db.prepare('INSERT INTO notes (profile_id, kind, title, content, organized, created_at, document_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const n of b.notes) {
      const key = `${n.profileId}|${n.createdAt}|${n.title}`;
      if (have.has(key) || !hasProfile.get(n.profileId)) continue;
      const linked = n.documentId && hasDocument.get(n.documentId) ? n.documentId : null;
      addNote.run(n.profileId, n.kind, n.title.slice(0, 120), n.content, n.organized ? 1 : 0, n.createdAt, linked);
      have.add(key);
      added.notes++;
    }
    const hasCall = db.prepare('SELECT 1 FROM calls WHERE id = ?');
    const addCall = db.prepare(
      `INSERT INTO calls (id, started_at, ended_at, profile_id, profile_name, mode, context, title, transcript, suggestions,
                          notes, summary, search_text, file, counterpart, line_count, preview)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    );
    for (const c of b.calls) {
      if (hasCall.get(c.id)) continue;
      const { lineCount, preview } = previewOf(c.transcript);
      addCall.run(
        c.id, c.startedAt, c.endedAt, c.profileId, c.profileName, c.mode, c.context, c.title,
        JSON.stringify(c.transcript), JSON.stringify(c.suggestions), c.notes ? JSON.stringify(c.notes) : null,
        c.summary ? JSON.stringify(c.summary) : null,
        searchText({ ...c, summary: c.summary as CallSummary | null }), c.counterpart, lineCount, preview,
      );
      added.calls++;
    }
    if (b.workflow) saveWorkflow(mergeWorkflow(getWorkflow(), b.workflow));
    let workflow = getWorkflow();
    for (const p of b.profiles) {
      const incoming = b.intake.find(v => v.session.profileId === p.id) ?? legacyIntake(p, b.notes.filter(n => n.profileId === p.id && !n.organized));
      let restored: IntakeBundle;
      try { restored = stageIntake(incoming, previous.get(p.id)); }
      catch (error) { if (error instanceof IntakeCapacityError) { intakeSkipped.push(p.name); continue; } throw error; }
      workflow = reconcileIntakeMemory(workflow, restored); writeIntake(restored);
    }
    saveWorkflow(workflow);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ...added, intakeSkipped };
}
