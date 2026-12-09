/**
 * My info: things entered once (a CV, a price list) and reused in any number of profiles.
 * A profile uses an item through a linked note holding the same content, so organizing, calls and backups work
 * exactly as for any note. Editing a text item rewrites those notes and marks them for organizing again.
 * PDFs (a CV file) are reused as they are; they can't be edited, only removed and saved again.
 */
import { randomUUID } from 'node:crypto';
import type { LibraryItem } from '@clariprompt/shared/types';
import { getDb } from './db';
import { allIntake, writeIntake, ensureIntakeTables } from './intake-store';
import { transitionIntake } from '@clariprompt/shared/intake';
import { reconcileIntakeMemory } from '@clariprompt/shared/intake-memory';
import { getWorkflow, saveWorkflow } from './workflow';
import { getProfile, pendingNotes } from './profiles';
import { assertOrganizationFits } from '@clariprompt/shared/organization-input';

type Row = Record<string, unknown>;
const MAX_CHARS = 200_000;

const titleOf = (content: string) => content.trim().split('\n')[0].trim().slice(0, 120) || 'Untitled';

function clean(content: string): string {
  const text = content.trim();
  if (!text) throw new Error('Add some text first.');
  if (text.length > MAX_CHARS) throw new Error('This is too long (max 200,000 characters).');
  return text;
}

export function listLibrary(): LibraryItem[] {
  ensureIntakeTables();
  const db = getDb();
  const used = new Map<string, { id: string; name: string }[]>();
  for (const r of db.prepare(
    'SELECT DISTINCT n.document_id AS doc, p.id AS id, p.name AS name, p.created_at AS created FROM notes n JOIN profiles p ON p.id = n.profile_id WHERE n.document_id IS NOT NULL ORDER BY p.created_at',
  ).all() as Row[]) {
    const list = used.get(String(r.doc)) ?? [];
    list.push({ id: String(r.id), name: String(r.name) });
    used.set(String(r.doc), list);
  }
  for (const row of db.prepare("SELECT s.value,p.id,p.name FROM intake_sources s JOIN profiles p ON p.id=s.profile_id WHERE json_extract(s.value,'$.origin')='library' AND json_extract(s.value,'$.active')=1").all() as Row[]) {
    const source = JSON.parse(String(row.value)) as { referenceId?: string };
    if (!source.referenceId?.startsWith('library:')) continue;
    const doc = source.referenceId.slice(8), list = used.get(doc) ?? [];
    if (!list.some(p => p.id === String(row.id))) list.push({ id: String(row.id), name: String(row.name) });
    used.set(doc, list);
  }
  return (db.prepare('SELECT * FROM documents ORDER BY updated_at DESC').all() as Row[]).map((r) => ({
    id: String(r.id),
    slot: r.slot == null ? null : String(r.slot),
    kind: r.kind === 'pdf' ? 'pdf' : 'text',
    title: String(r.title),
    content: String(r.content),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    usedBy: used.get(String(r.id)) ?? [],
  }));
}

function getItem(id: string): LibraryItem {
  const item = listLibrary().find((d) => d.id === id);
  if (!item) throw new Error('That item is no longer in My info.');
  return item;
}

function insertItem(slot: string | null, kind: 'text' | 'pdf', title: string, content: string): LibraryItem {
  const id = randomUUID();
  const now = Date.now();
  getDb()
    .prepare('INSERT INTO documents (id, slot, kind, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, slot ? slot.slice(0, 100) : null, kind, title.slice(0, 120), content, now, now);
  return getItem(id);
}

export function createLibraryItem(slot: string | null, content: string): LibraryItem {
  const text = clean(content);
  return insertItem(slot, 'text', titleOf(text), text);
}

/** New text for an item: every profile using it gets it too, marked to be organized again. Returns how many. */
export function updateLibraryItem(id: string, content: string): { profiles: number } {
  const text = clean(content);
  const db = getDb();
  if (getItem(id).kind === 'pdf') throw new Error("A PDF can't be edited here. Remove it and save the new file instead.");
  ensureIntakeTables();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(titleOf(text), text, Date.now(), id);
    const changed = db.prepare('SELECT DISTINCT profile_id FROM notes WHERE document_id = ? AND content != ?').all(id, text) as Row[];
    db.prepare('UPDATE notes SET title = ?, content = ?, organized = 0 WHERE document_id = ? AND content != ?').run(titleOf(text), text, id, text);
    for (const row of changed) {
      const profileId = String(row.profile_id);
      assertOrganizationFits(getProfile(profileId), pendingNotes(profileId));
    }
    const changedProfiles = new Set(changed.map(row => String(row.profile_id)));
    let workflow = getWorkflow();
    for (let bundle of allIntake()) {
      const linked = bundle.sources.filter(v => v.referenceId === `library:${id}` && v.kind === 'text' && v.content !== text);
      for (const source of linked) bundle = transitionIntake(bundle, { type: 'edit-source', sourceId: source.id, content: text, expectedRevision: source.revision, keepReference: true });
      if (linked.length) { workflow = reconcileIntakeMemory(workflow, bundle); writeIntake(bundle); changedProfiles.add(bundle.session.profileId); }
    }
    saveWorkflow(workflow);
    db.exec('COMMIT');
    return { profiles: changedProfiles.size };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Removes the item from My info. Profiles keep their copy (the note simply stops being linked). */
export function deleteLibraryItem(id: string): void {
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE notes SET document_id = NULL WHERE document_id = ?').run(id);
    db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Adds the item to a profile as a linked note (once: using it again does nothing). */
export function useLibraryItem(id: string, profileId: string): void {
  const item = getItem(id);
  getProfile(profileId); // throws if missing
  const db = getDb();
  if (db.prepare('SELECT 1 FROM notes WHERE profile_id = ? AND document_id = ?').get(profileId, id)) return;
  assertOrganizationFits(getProfile(profileId), [...pendingNotes(profileId), item]);
  db.prepare('INSERT INTO notes (profile_id, kind, title, content, organized, created_at, document_id) VALUES (?, ?, ?, ?, 0, ?, ?)')
    .run(profileId, item.kind, item.title, item.content, Date.now(), id);
}

/** Saves an existing note (text or PDF) to My info and links it, so other profiles can use it too. */
export function saveNoteToLibrary(noteId: number, slot: string | null): LibraryItem {
  const db = getDb();
  const note = db.prepare('SELECT kind, title, content, document_id FROM notes WHERE id = ?').get(noteId) as Row | undefined;
  if (!note) throw new Error('Note not found.');
  if (note.document_id != null) return getItem(String(note.document_id));
  const item = note.kind === 'pdf'
    ? insertItem(slot, 'pdf', String(note.title), String(note.content))
    : createLibraryItem(slot, String(note.content));
  db.prepare('UPDATE notes SET document_id = ?, content = ? WHERE id = ?').run(item.id, item.content, noteId);
  return item;
}
