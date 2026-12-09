import { getDb } from './db';
import { IntakeBundle, IntakeSession, IntakeSource, changedSources, legacyIntake, mergeExclusions, needsNoSources, transitionIntake, writesSessionOnly, type IntakeAction } from '@clariprompt/shared/intake';
import { reconcileIntakeMemory, removeProfileMemory } from '@clariprompt/shared/intake-memory';
import { emptyWorkflow, WorkflowSchema, type WorkflowState } from '@clariprompt/shared/workflow';

function getWorkflow(): WorkflowState {
  const row = getDb().prepare('SELECT value FROM local_workflow WHERE id=1').get() as { value: string } | undefined;
  return row ? WorkflowSchema.parse(JSON.parse(row.value)) : emptyWorkflow();
}
function saveWorkflow(w: WorkflowState): void { getDb().prepare('INSERT INTO local_workflow(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(JSON.stringify(WorkflowSchema.parse(w))); }

export function ensureIntakeTables(): void {
  getDb().exec(`CREATE TABLE IF NOT EXISTS profile_intake (profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS intake_sources (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, value TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS intake_sources_profile ON intake_sources(profile_id);
    CREATE TABLE IF NOT EXISTS local_workflow (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);`);
}
export function readIntake(profileId: string): IntakeBundle {
  ensureIntakeTables();
  const row = getDb().prepare('SELECT value FROM profile_intake WHERE profile_id=?').get(profileId) as { value: string } | undefined;
  if (!row) {
    const profile = getDb().prepare('SELECT id,brain,created_at FROM profiles WHERE id=?').get(profileId) as { id: string; brain: string; created_at: number } | undefined;
    if (!profile) throw Error('Profile not found.');
    const notes = getDb().prepare('SELECT id,kind,title,content FROM notes WHERE profile_id=? AND organized=0 ORDER BY created_at').all(profileId) as { id: number; kind: 'text' | 'pdf'; title: string; content: string }[];
    return legacyIntake({ ...profile, createdAt: profile.created_at }, notes);
  }
  const rows = getDb().prepare('SELECT value FROM intake_sources WHERE profile_id=?').all(profileId) as { value: string }[];
  return IntakeBundle.parse({ session: JSON.parse(row.value), sources: rows.map(v => JSON.parse(v.value)) });
}
/** Raw stored sources, already validated when written. Used for session-only actions. */
function storedSources(profileId: string): IntakeSource[] {
  return (getDb().prepare('SELECT value FROM intake_sources WHERE profile_id=?').all(profileId) as { value: string }[]).map(v => JSON.parse(v.value) as IntakeSource);
}
function putSources(profileId: string, sources: IntakeSource[]): void {
  const db = getDb();
  const put = db.prepare('INSERT INTO intake_sources(id,profile_id,value) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value WHERE intake_sources.profile_id=excluded.profile_id');
  for (const source of sources) {
    const old = db.prepare('SELECT profile_id FROM intake_sources WHERE id=?').get(source.id) as { profile_id: string } | undefined;
    if (old && old.profile_id !== profileId) throw Error('A source belongs to another profile.');
    put.run(source.id, source.profileId, JSON.stringify(source));
  }
}
function putSession(session: IntakeSession): void {
  getDb().prepare('INSERT INTO profile_intake(profile_id,value) VALUES(?,?) ON CONFLICT(profile_id) DO UPDATE SET value=excluded.value').run(session.profileId, JSON.stringify(session));
}
export function writeIntake(bundle: IntakeBundle): void {
  const b = IntakeBundle.parse(bundle), db = getDb();
  putSession(b.session);
  const wanted = new Set(b.sources.map(v => v.id));
  for (const row of db.prepare('SELECT id FROM intake_sources WHERE profile_id=?').all(b.session.profileId) as { id: string }[]) if (!wanted.has(row.id)) db.prepare('DELETE FROM intake_sources WHERE id=?').run(row.id);
  putSources(b.session.profileId, b.sources);
}
/** Opening a profile writes only when an older profile must first be migrated to intake storage. */
export function openIntake(profileId: string): IntakeBundle {
  return savedIntakeSession(profileId) ? readIntake(profileId) : actIntake(profileId, { type: 'initialize' });
}
export function actIntake(profileId: string, action: IntakeAction): IntakeBundle {
  ensureIntakeTables(); const db = getDb(); db.exec('BEGIN IMMEDIATE');
  try {
    const stored = savedIntakeSession(profileId);
    // Frequent session-only actions neither validate nor rewrite the sources (keeps the main process responsive).
    if (stored && needsNoSources(action)) {
      const next = transitionIntake({ session: stored, sources: [] }, action);
      putSession(next.session);
      db.exec('COMMIT');
      return { session: next.session, sources: storedSources(profileId) };
    }
    const before = readIntake(profileId);
    const next = transitionIntake(before, action);
    if (action.type === 'remove-source' && action.sourceId === `legacy-brain:${profileId}`) db.prepare("UPDATE profiles SET brain='' WHERE id=?").run(profileId);
    if (action.type === 'remove-source' && action.sourceId.startsWith(`legacy-note:${profileId}:`)) {
      // Restored legacy sources can carry another device's note number: delete only the note with the same text.
      const removed = before.sources.find(v => v.id === action.sourceId);
      if (removed) db.prepare('DELETE FROM notes WHERE profile_id=? AND id=? AND content=?').run(profileId, Number(action.sourceId.split(':').at(-1)), removed.content);
    }
    putSession(next.session);
    if (!(stored && writesSessionOnly(action))) {
      const changes = stored ? changedSources(before.sources, next.sources) : { put: next.sources, remove: [] };
      for (const key of changes.remove) db.prepare('DELETE FROM intake_sources WHERE id=? AND profile_id=?').run(key, profileId);
      putSources(profileId, changes.put);
      saveWorkflow(reconcileIntakeMemory(getWorkflow(), next));
    }
    db.exec('COMMIT'); return next;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Session-only actions for autosave paths; returns just the session. */
export function actIntakeSession(profileId: string, action: IntakeAction): IntakeSession {
  if (!needsNoSources(action)) return actIntake(profileId, action).session;
  ensureIntakeTables(); const db = getDb(); db.exec('BEGIN IMMEDIATE');
  try {
    const stored = savedIntakeSession(profileId);
    if (!stored) throw Error('Open this profile before saving.');
    const next = transitionIntake({ session: stored, sources: [] }, action);
    putSession(next.session);
    db.exec('COMMIT'); return next.session;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function allIntake(): IntakeBundle[] {
  ensureIntakeTables();
  return (getDb().prepare('SELECT profile_id FROM profile_intake').all() as { profile_id: string }[]).map(v => readIntake(v.profile_id));
}
/** Every profile, including ones not yet migrated (read as their legacy sources). */
export function allProfileIntake(): IntakeBundle[] {
  ensureIntakeTables();
  return (getDb().prepare('SELECT id FROM profiles').all() as { id: string }[]).map(v => readIntake(v.id));
}
export function deleteIntakeProfile(profileId: string): void {
  ensureIntakeTables(); const db = getDb(); db.exec('BEGIN IMMEDIATE');
  try {
    const previous = getWorkflow(), session = savedIntakeSession(profileId);
    if (session) previous.intelligence.intakeExclusions[profileId] = mergeExclusions(previous.intelligence.intakeExclusions[profileId] ?? [], session.exclusions);
    saveWorkflow(removeProfileMemory(previous, profileId));
    db.prepare('DELETE FROM profiles WHERE id=?').run(profileId);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
export function savedIntakeSession(profileId: string): IntakeSession | undefined {
  ensureIntakeTables(); const r = getDb().prepare('SELECT value FROM profile_intake WHERE profile_id=?').get(profileId) as { value: string } | undefined;
  return r ? IntakeSession.parse(JSON.parse(r.value)) : undefined;
}
export function saveIntakeDraft(profileId: string, text: string, expectedRevision: number): IntakeSession {
  ensureIntakeTables(); const db = getDb(); db.exec('BEGIN IMMEDIATE');
  try {
    const previous = savedIntakeSession(profileId);
    if (!previous) throw Error('Open this profile before saving a draft.');
    const next = transitionIntake({ session: previous, sources: [] }, { type: 'draft', text, expectedRevision });
    db.prepare('UPDATE profile_intake SET value=? WHERE profile_id=?').run(JSON.stringify(next.session), profileId);
    db.exec('COMMIT'); return next.session;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function forgetIntakeSourceFact(sourceId: string): void {
  ensureIntakeTables();
  const row = getDb().prepare('SELECT value FROM intake_sources WHERE id=?').get(sourceId) as { value: string } | undefined;
  if (!row) return;
  const source = IntakeSource.parse(JSON.parse(row.value));
  actIntake(source.profileId, { type: 'forget', key: `source:${sourceId}`, sourceIds: [sourceId] });
}
