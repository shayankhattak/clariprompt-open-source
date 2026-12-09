import { readImportDocument } from '@clariprompt/shared/document-import';
/** Profiles (separate knowledge sets) and their raw notes, stored in SQLite. */
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { LIMITS } from '@clariprompt/shared/api';
import { assertOrganizationFits, assertOrganizationUnchanged, type OrganizationSnapshot } from '@clariprompt/shared/organization-input';
import type { Mode } from '@clariprompt/shared/modes';
import { brainForUse } from '@clariprompt/shared/profile-brain';
import type { Note, Profile } from '@clariprompt/shared/types';
import { getDb } from './db';
import { readIntake, savedIntakeSession, writeIntake, actIntake, deleteIntakeProfile } from './intake-store';
import { selectIntakeContext, cloneIntake, IntakeSource, defaultUsePolicy } from '@clariprompt/shared/intake';
import { reconcileIntakeMemory } from '@clariprompt/shared/intake-memory';
import { getWorkflow, saveWorkflow } from './workflow';

const MAX_TEXT_CHARS = 200_000;

type Row = Record<string, unknown>;

function toProfile(r: Row): Profile {
  return {
    id: String(r.id),
    name: String(r.name),
    mode: r.mode as Mode,
    brain: String(r.brain),
    conflicts: JSON.parse(String(r.conflicts)),
    gaps: JSON.parse(String(r.gaps)),
    organizedAt: r.organized_at == null ? null : Number(r.organized_at),
    createdAt: Number(r.created_at),
    ...(r.unorganized == null ? {} : { unorganized: Number(r.unorganized) }),
  };
}

function toNote(r: Row): Note {
  const kind = r.kind === 'pdf' ? 'pdf' : 'text';
  const content = String(r.content);
  return {
    id: Number(r.id),
    profileId: String(r.profile_id),
    kind,
    title: String(r.title),
    preview:
      kind === 'pdf'
        ? `PDF · ${Math.round((content.length * 0.75) / 1024)} KB`
        : content.slice(0, 180) + (content.length > 180 ? '…' : ''),
    organized: Number(r.organized) === 1,
    createdAt: Number(r.created_at),
    documentId: r.document_id == null ? null : String(r.document_id),
  };
}

export function listProfiles(): Profile[] {
  return (
    getDb()
      .prepare('SELECT p.*, (SELECT COUNT(*) FROM notes n WHERE n.profile_id = p.id AND n.organized = 0) AS unorganized FROM profiles p ORDER BY p.created_at')
      .all() as Row[]
  ).map(toProfile).map(p => {
    if (!savedIntakeSession(p.id)) return p;
    const intake = readIntake(p.id);
    return { ...p, brain: selectIntakeContext(intake).text, unorganized: intake.sources.filter(v => v.active && !v.restored && v.kind !== 'text' && v.policy.processing === 'allowed' && v.policy.context).length };
  });
}

export function getProfile(id: string): Profile {
  const r = getDb().prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw new Error('Profile not found.');
  return toProfile(r);
}

/** The profile as calls, practice and summaries read it: notes added since the last organize count too. */
export function getProfileForUse(id: string): Profile {
  const p = getProfile(id);
  const intake = savedIntakeSession(id);
  if (intake) return { ...p, brain: selectIntakeContext(readIntake(id), LIMITS.brainChars).text, restrictedHistory: intake.historyRestricted || intake.quarantined };
  return { ...p, brain: brainForUse(p.brain, pendingNotes(id), LIMITS.brainChars) };
}

export function createProfile(mode: Mode, name: string): Profile {
  const id = randomUUID();
  getDb()
    .prepare('INSERT INTO profiles (id, name, mode, created_at) VALUES (?, ?, ?, ?)')
    .run(id, name.trim().slice(0, 80) || 'Untitled', mode, Date.now());
  return getProfile(id);
}

export function updateProfile(id: string, patch: { name?: string; brain?: string; mode?: Mode }): Profile {
  if (patch.name !== undefined) {
    getDb().prepare('UPDATE profiles SET name = ? WHERE id = ?').run(patch.name.trim().slice(0, 80) || 'Untitled', id);
  }
  if (patch.brain !== undefined) {
    getDb().prepare('UPDATE profiles SET brain = ? WHERE id = ?').run(patch.brain, id);
  }
  if (patch.mode !== undefined) {
    getDb().prepare('UPDATE profiles SET mode = ? WHERE id = ?').run(patch.mode, id);
  }
  return getProfile(id);
}

/** A copy of the profile with its knowledge base and notes, to start a similar one (another interview, client…). */
export function duplicateProfile(id: string, name: string): Profile {
  const src = getProfile(id);
  const copy = randomUUID();
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO profiles (id, name, mode, brain, conflicts, gaps, organized_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      copy, name.trim().slice(0, 80) || src.name, src.mode, src.brain, JSON.stringify(src.conflicts), JSON.stringify(src.gaps), src.organizedAt, Date.now(),
    );
    // Linked My info notes stay linked: the copy keeps using the same CV, price list…
    db.prepare('INSERT INTO notes (profile_id, kind, title, content, organized, created_at, document_id) SELECT ?, kind, title, content, organized, created_at, document_id FROM notes WHERE profile_id = ? ORDER BY created_at').run(copy, id);
    if (savedIntakeSession(id)) {
      const cloned = cloneIntake(readIntake(id), copy);
      writeIntake(cloned);
      saveWorkflow(reconcileIntakeMemory(getWorkflow(), cloned));
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return getProfile(copy);
}

export function deleteProfile(id: string): void {
  deleteIntakeProfile(id);
}

export function saveOrganized(id: string, brain: string, conflicts: string[], gaps: string[], noteIds: number[], expected?: OrganizationSnapshot): Profile {
  const db = getDb();
  db.exec('BEGIN');
  try {
    if (expected) assertOrganizationUnchanged(expected, getProfile(id), pendingNotes(id));
    db.prepare('UPDATE profiles SET brain = ?, conflicts = ?, gaps = ?, organized_at = ? WHERE id = ?').run(
      brain,
      JSON.stringify(conflicts),
      JSON.stringify(gaps),
      Date.now(),
      id,
    );
    const mark = db.prepare('UPDATE notes SET organized = 1 WHERE id = ? AND profile_id = ?');
    for (const n of noteIds) mark.run(n, id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return getProfile(id);
}

// --- notes ---

export function listNotes(profileId: string): Note[] {
  return (
    getDb().prepare('SELECT * FROM notes WHERE profile_id = ? ORDER BY created_at DESC').all(profileId) as Row[]
  ).map(toNote);
}

/** Notes not yet merged into the knowledge base, with full content. */
export function pendingNotes(profileId: string): { id: number; kind: 'text' | 'pdf'; title: string; content: string }[] {
  return (
    getDb()
      .prepare('SELECT id, kind, title, content FROM notes WHERE profile_id = ? AND organized = 0 ORDER BY created_at')
      .all(profileId) as Row[]
  ).map((r) => ({
    id: Number(r.id),
    kind: r.kind === 'pdf' ? 'pdf' : 'text',
    title: String(r.title),
    content: String(r.content),
  }));
}

function insertNote(profileId: string, kind: 'text' | 'pdf', title: string, content: string): void {
  assertOrganizationFits(getProfile(profileId), [...pendingNotes(profileId), { kind, title: title.slice(0, 120), content }]);
  getDb()
    .prepare('INSERT INTO notes (profile_id, kind, title, content, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(profileId, kind, title.slice(0, 120), content, Date.now());
}

export function addTextNote(profileId: string, text: string): void {
  const t = text.trim();
  if (!t) throw new Error('Note is empty.');
  if (t.length > MAX_TEXT_CHARS) throw new Error('Note is too long (max 200,000 characters).');
  const firstLine = t.split('\n')[0];
  if (savedIntakeSession(profileId)) {
    const id = randomUUID(), now = Date.now();
    actIntake(profileId, { type: 'capture', operationId: id, sources: [IntakeSource.parse({ id, profileId, kind: 'text', title: firstLine.slice(0, 120), content: t, policy: defaultUsePolicy(), revision: 1, createdAt: now, updatedAt: now })] }); return;
  }
  // "…" only when the first line itself is cut (a short label over a long text keeps its plain title).
  insertNote(profileId, 'text', firstLine.slice(0, 60) + (firstLine.length > 60 ? '…' : ''), t);
}

/** Add .pdf / .docx / .txt / .md files. Returns names of files that were skipped, with reasons. */
export async function addFileNotes(profileId: string, files: string[]): Promise<string[]> {
  const skipped: string[] = [];
  for (const f of files) {
    const name = path.basename(f);
    try {
      const note = await readImportDocument({
        name, size: statSync(f).size, bytes: async () => new Uint8Array(readFileSync(f)),
        text: async () => readFileSync(f, 'utf8'), base64: async bytes => Buffer.from(bytes).toString('base64'),
        inflateRaw: async bytes => new Uint8Array(inflateRawSync(bytes, { maxOutputLength: 8 * 1024 * 1024 })),
      });
      insertNote(profileId, note.kind, note.title, note.content);
    } catch (e) {
      skipped.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return skipped;
}

export function deleteNote(id: number): void {
  getDb().prepare('DELETE FROM notes WHERE id = ?').run(id);
}
