import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from './paths';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  mode         TEXT NOT NULL,
  brain        TEXT NOT NULL DEFAULT '',
  conflicts    TEXT NOT NULL DEFAULT '[]',
  gaps         TEXT NOT NULL DEFAULT '[]',
  organized_at INTEGER,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,            -- 'text' | 'pdf'
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,            -- text, or base64 PDF
  organized   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_profile ON notes(profile_id);

CREATE TABLE IF NOT EXISTS calls (
  id           TEXT PRIMARY KEY,
  started_at   INTEGER NOT NULL,
  ended_at     INTEGER NOT NULL,
  profile_id   TEXT,                    -- may point to a deleted profile
  profile_name TEXT,
  mode         TEXT,
  context      TEXT NOT NULL DEFAULT '',
  title        TEXT NOT NULL DEFAULT '',
  transcript   TEXT NOT NULL,           -- JSON [{source, text, at}]
  suggestions  TEXT NOT NULL DEFAULT '[]', -- JSON [{at, text}]
  notes        TEXT,                    -- JSON LiveNotes
  summary      TEXT,                    -- JSON CallSummary
  search_text  TEXT NOT NULL DEFAULT '', -- lowercase text for search
  file         TEXT                     -- Markdown copy of the transcript
);
CREATE INDEX IF NOT EXISTS calls_started ON calls(started_at DESC);
`;

/** Columns added after the first release. Existing databases gain them in place; nothing is rewritten. */
function migrate(d: DatabaseSync): void {
  // My info: items entered once and reused by many profiles; each profile keeps a linked copy as a note.
  d.exec(`CREATE TABLE IF NOT EXISTS documents (
    id         TEXT PRIMARY KEY,
    slot       TEXT,                     -- the guided question it answers ('interview.cv'), or NULL
    kind       TEXT NOT NULL DEFAULT 'text', -- 'text' | 'pdf'
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,            -- text, or base64 PDF
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  const documentColumns = new Set((d.prepare('PRAGMA table_info(documents)').all() as { name: string }[]).map((c) => c.name));
  if (!documentColumns.has('kind')) d.exec("ALTER TABLE documents ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
  const noteColumns = new Set((d.prepare('PRAGMA table_info(notes)').all() as { name: string }[]).map((c) => c.name));
  if (!noteColumns.has('document_id')) d.exec('ALTER TABLE notes ADD COLUMN document_id TEXT REFERENCES documents(id) ON DELETE SET NULL');
  d.exec('CREATE INDEX IF NOT EXISTS notes_document ON notes(document_id)');

  const columns = new Set((d.prepare('PRAGMA table_info(calls)').all() as { name: string }[]).map((c) => c.name));
  if (!columns.has('counterpart')) {
    d.exec("ALTER TABLE calls ADD COLUMN counterpart TEXT NOT NULL DEFAULT ''"); // who the call was with
  }
  d.exec('CREATE INDEX IF NOT EXISTS calls_counterpart ON calls(counterpart COLLATE NOCASE)');
  // What the History list shows, so listing never parses whole transcripts.
  if (!columns.has('line_count')) d.exec('ALTER TABLE calls ADD COLUMN line_count INTEGER');
  if (!columns.has('preview')) d.exec('ALTER TABLE calls ADD COLUMN preview TEXT');
  const stale = d.prepare('SELECT id, transcript FROM calls WHERE line_count IS NULL OR preview IS NULL').all() as { id: string; transcript: string }[];
  if (stale.length) {
    const set = d.prepare('UPDATE calls SET line_count = ?, preview = ? WHERE id = ?');
    d.exec('BEGIN');
    try {
      for (const r of stale) {
        let lines: { source: string; text: string }[] = [];
        try { lines = JSON.parse(r.transcript) as typeof lines; } catch { /* unreadable: counted as empty */ }
        const first = lines.find((l) => l.source === 'them') ?? lines[0];
        set.run(lines.length, first ? String(first.text).slice(0, 120) : '', r.id);
      }
      d.exec('COMMIT');
    } catch (e) {
      d.exec('ROLLBACK');
      throw e;
    }
  }
}

let db: DatabaseSync | null = null;
let activePath = '';
export function closeDb(): void { db?.close(); db = null; activePath = ''; }

export function getDb(directory = dataDir()): DatabaseSync {
  const nextPath = path.join(directory, 'clariprompt.db');
  if (db && activePath !== nextPath) { db.close(); db = null; }
  if (!db) {
    mkdirSync(directory, { recursive: true });
    db = new DatabaseSync(nextPath);
    activePath = nextPath;
    db.exec(SCHEMA);
    migrate(db);
  }
  return db;
}
