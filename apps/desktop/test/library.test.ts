import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { PDFDocument } from 'pdf-lib';
import { build } from 'esbuild';

// The real desktop store (SQLite through node:sqlite), bundled with Electron and the account folder stubbed out.
async function loadStore(): Promise<any> {
  const out = mkdtempSync(path.join(tmpdir(), 'cp-library-build-'));
  await build({
    stdin: {
      contents: `export * from './src/main/library'; export * from './src/main/profiles'; export * from './src/main/intake-store'; export { getWorkflow } from './src/main/workflow'; export { exportBackup, importBackup } from './src/main/data'; export { getDb, closeDb } from './src/main/db';`,
      resolveDir: process.cwd(), loader: 'ts',
    },
    outfile: path.join(out, 'store.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'warning',
    plugins: [{
      name: 'stubs',
      setup(b) {
        b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
        b.onResolve({ filter: /\/paths$/ }, () => ({ path: 'paths', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({
          contents: a.path === 'electron' ? 'export const app = { getPath: () => process.env.CP_TEST_DIR };' : 'export const dataDir = () => process.env.CP_TEST_DIR; export const iconPath = () => "";',
          loader: 'js',
        }));
      },
    }],
  });
  return import(pathToFileURL(path.join(out, 'store.mjs')).href);
}

const fresh = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cp-library-'));
  process.env.CP_TEST_DIR = dir;
  return dir;
};

test('persistent intake uses real SQLite transactions, shared memory and revision checks', async () => {
  const s = await loadStore(), dir = fresh();
  try {
    const p = s.createProfile('client', 'Intake');
    s.actIntake(p.id, { type: 'initialize' });
    const source = (id: string, text: string, local = false) => ({ id, profileId: p.id, kind: 'text', title: id, content: text, policy: { processing: local ? 'local-only' : 'allowed', context: true, learning: true }, revision: 1, createdAt: 1, updatedAt: 1 });
    s.actIntake(p.id, { type: 'capture', operationId: 'one', sources: [source('one', 'CURRENT_SQLITE_FACT')] });
    s.actIntake(p.id, { type: 'capture', operationId: 'private', sources: [source('private', 'SQLITE_SECRET', true)] });
    assert.match(s.getProfileForUse(p.id).brain, /CURRENT_SQLITE_FACT/);
    assert.doesNotMatch(s.getProfileForUse(p.id).brain, /SQLITE_SECRET/);
    assert.equal(s.getWorkflow().intelligence.facts.filter((f: {status:string}) => f.status === 'source-backed').length, 1);
    const revision = s.readIntake(p.id).session.draftRevision;
    s.saveIntakeDraft(p.id, 'Saved unfinished draft', revision);
    assert.throws(() => s.saveIntakeDraft(p.id, 'Stale draft', revision), /changed in another window/);
    s.closeDb();
    assert.equal(s.readIntake(p.id).session.draft, 'Saved unfinished draft');
    s.getDb().exec('PRAGMA query_only=ON');
    assert.throws(() => s.actIntake(p.id, { type: 'capture', operationId: 'denied', sources: [source('denied', 'Should not persist')] }), /readonly|read-only/i);
    s.getDb().exec('PRAGMA query_only=OFF');
    assert.equal(s.readIntake(p.id).sources.length, 2);
    const copy = s.duplicateProfile(p.id, 'Copy');
    assert.match(s.getProfileForUse(copy.id).brain, /CURRENT_SQLITE_FACT/);
    assert.equal(s.readIntake(copy.id).session.draft, '');
  } finally { s.closeDb(); rmSync(dir, { recursive: true, force: true }); }
});

test('linked My info sources update intake profiles while explicit overrides stay independent', async () => {
  const s = await loadStore(), dir = fresh();
  try {
    const p = s.createProfile('sales', 'Linked intake'), item = s.createLibraryItem(null, 'Price\n\n$200/hour');
    s.actIntake(p.id, { type: 'initialize' });
    s.actIntake(p.id, { type: 'capture', operationId: 'linked', sources: [{ id: 'linked', profileId: p.id, kind: 'text', title: item.title, content: item.content, referenceId: `library:${item.id}`, origin: 'library', policy: { processing: 'allowed', context: true, learning: true }, revision: 1, createdAt: 1, updatedAt: 1 }] });
    assert(s.listLibrary()[0].usedBy.some((v: {id:string}) => v.id === p.id));
    assert.equal(s.updateLibraryItem(item.id, 'Price\n\n$250/hour').profiles, 1);
    assert.match(s.getProfileForUse(p.id).brain, /\$250/); assert.doesNotMatch(s.getProfileForUse(p.id).brain, /\$200/);
    s.actIntake(p.id, { type: 'edit-source', sourceId: 'linked', content: 'Client-specific price: $300/hour', expectedRevision: 2 });
    s.updateLibraryItem(item.id, 'Price\n\n$275/hour');
    assert.match(s.getProfileForUse(p.id).brain, /\$300/); assert.doesNotMatch(s.getProfileForUse(p.id).brain, /\$275/);
  } finally { s.closeDb(); rmSync(dir, { recursive: true, force: true }); }
});

test('SQLite backup recovery quarantines new memory and existing exclusions win over older snapshots', async () => {
  const s = await loadStore(), dirA = fresh(); let dirB = '';
  try {
    const p = s.createProfile('custom', 'Recovery');
    s.actIntake(p.id, { type: 'initialize' });
    s.actIntake(p.id, { type: 'capture', operationId: 'source', sources: [{ id: 'source', profileId: p.id, kind: 'text', title: 'Original', content: 'REMOVED_SQLITE_FACT', policy: { processing: 'allowed', context: true, learning: true }, revision: 1, createdAt: 1, updatedAt: 1 }] });
    const backup = s.exportBackup({}); assert.equal(backup.version, 2);
    s.actIntake(p.id, { type: 'forget', key: 'source:source', sourceIds: ['source'] });
    s.importBackup(backup);
    assert.doesNotMatch(s.getProfileForUse(p.id).brain, /REMOVED_SQLITE_FACT/);
    s.closeDb(); dirB = fresh();
    s.importBackup(backup);
    assert.equal(s.readIntake(p.id).session.quarantined, true);
    assert.equal(s.getProfileForUse(p.id).brain, '');
    s.actIntake(p.id, { type: 'activate' });
    assert.match(s.getProfileForUse(p.id).brain, /REMOVED_SQLITE_FACT/);
    assert.equal(s.readIntake(p.id).session.job, null);
  } finally { s.closeDb(); rmSync(dirA, { recursive: true, force: true }); if (dirB) rmSync(dirB, { recursive: true, force: true }); }
});

test('read-only and full SQLite storage reject writes without losing existing notes', async () => {
  const s = await loadStore(), dir = fresh();
  try {
    const profile = s.createProfile('interview', 'Write recovery');
    s.addTextNote(profile.id, 'Existing saved fact');
    const db = s.getDb();
    db.exec('PRAGMA query_only=ON');
    assert.throws(() => s.addTextNote(profile.id, 'Denied fact'), /readonly|read-only/i);
    db.exec('PRAGMA query_only=OFF');
    const pages = Number(db.prepare('PRAGMA page_count').get().page_count);
    assert(Number.isSafeInteger(pages) && pages > 0);
    db.exec(`PRAGMA max_page_count=${pages}`);
    assert.throws(() => s.addTextNote(profile.id, 'X'.repeat(200_000)), /full/i);
    assert.equal(s.pendingNotes(profile.id).length, 1);
    db.exec('PRAGMA max_page_count=1073741823');
    s.addTextNote(profile.id, 'Recovered write');
    s.closeDb();
    assert.equal(s.pendingNotes(profile.id).length, 2);
    assert.equal(s.pendingNotes(profile.id)[0].content, 'Existing saved fact');
  } finally {
    s.closeDb(); assert.equal(path.dirname(path.resolve(dir)), path.resolve(tmpdir())); assert(path.basename(dir).startsWith('cp-library-'));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('document intake limits preserve accepted notes through rejection and reopen', async () => {
  const s = await loadStore(), dir = fresh();
  try {
    const profile = s.createProfile('interview', 'Batch');
    const files = Array.from({ length: 51 }, (_, i) => { const file = path.join(dir, `note-${i}.txt`); writeFileSync(file, `Fictional fact ${i}`); return file; });
    const skipped = await s.addFileNotes(profile.id, files);
    assert.equal(skipped.length, 1); assert.match(skipped[0], /50 pending notes/);
    assert.equal(s.pendingNotes(profile.id).length, 50);
    s.closeDb(); assert.equal(s.pendingNotes(profile.id).length, 50);
    assert.throws(() => s.addTextNote(profile.id, 'Overflow'), /50 pending notes/);
    const item = s.createLibraryItem(null, 'Another source');
    assert.throws(() => s.useLibraryItem(item.id, profile.id), /50 pending notes/);
    s.saveOrganized(profile.id, 'Organized', [], [], s.pendingNotes(profile.id).map((n: {id:number}) => n.id));
    assert.deepEqual(await s.addFileNotes(profile.id, [files[50]]), []);
    assert.equal(s.pendingNotes(profile.id).length, 1);
  } finally {
    s.closeDb();
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(tmpdir()));
    assert(path.basename(dir).startsWith('cp-library-'));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mixed valid and invalid PDFs retain valid files and reject aggregate overflow', async () => {
  const s = await loadStore(), dir = fresh();
  try {
    const profile = s.createProfile('interview', 'PDF batch');
    const valid = await PDFDocument.create(); valid.addPage();
    const small = path.join(dir, 'valid.pdf'), invalid = path.join(dir, 'renamed.pdf');
    writeFileSync(small, await valid.save()); writeFileSync(invalid, 'not a PDF');
    const skipped = await s.addFileNotes(profile.id, [invalid, small]);
    assert.equal(skipped.length, 1); assert.match(skipped[0], /not a PDF/);
    assert.equal(s.listNotes(profile.id).length, 1);
    const large = await PDFDocument.create(); large.addPage(); large.context.register(large.context.stream(new Uint8Array(8 * 1024 * 1024)));
    const bytes = await large.save({ useObjectStreams: false });
    const files = [0,1,2].map(i => { const file = path.join(dir, `large-${i}.pdf`); writeFileSync(file, bytes); return file; });
    const rejected = await s.addFileNotes(profile.id, files);
    assert.equal(rejected.length, 1); assert.match(rejected[0], /30 MB/);
    assert.equal(s.listNotes(profile.id).length, 3);
  } finally {
    s.closeDb();
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(tmpdir())); assert(path.basename(dir).startsWith('cp-library-'));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('My info: reuse across profiles, edit once everywhere, duplicate, unlink, backup', async () => {
  const s = await loadStore();
  const dir = fresh();
  try {
    const a = s.createProfile('interview', 'Acme');
    const b = s.createProfile('interview', 'Globex');
    const cv = s.createLibraryItem('interview.cv', 'CV\n\nJane Doe, Senior PM');
    assert.equal(cv.title, 'CV');
    s.useLibraryItem(cv.id, a.id);
    s.useLibraryItem(cv.id, b.id);
    s.useLibraryItem(cv.id, a.id); // already there: no second copy
    assert.equal(s.listNotes(a.id).length, 1);
    assert.deepEqual(s.listLibrary()[0].usedBy.map((p: { name: string }) => p.name), ['Acme', 'Globex']);
    assert.equal(s.listNotes(a.id)[0].documentId, cv.id);

    // Organized, then the CV changes: both profiles get the new text and need organizing again.
    s.saveOrganized(a.id, '## Experience\n- Senior PM', [], [], s.listNotes(a.id).map((n: { id: number }) => n.id));
    assert.equal(s.listNotes(a.id)[0].organized, true);
    assert.deepEqual(s.updateLibraryItem(cv.id, 'CV\n\nJane Doe, Head of Product'), { profiles: 2 });
    const [note] = s.listNotes(a.id);
    assert.equal(note.organized, false);
    assert.match(note.preview, /Head of Product/);
    assert.match(s.getProfileForUse(a.id).brain, /Head of Product/, 'the new text counts in calls straight away');
    assert.deepEqual(s.updateLibraryItem(cv.id, 'CV\n\nJane Doe, Head of Product'), { profiles: 0 }, 'unchanged text touches nothing');

    // A copy keeps using the same item.
    const copy = s.duplicateProfile(a.id, 'Acme (copy)');
    assert.equal(s.listNotes(copy.id)[0].documentId, cv.id);
    assert.equal(s.listLibrary()[0].usedBy.length, 3);

    // A plain note saved to My info becomes linked.
    s.addTextNote(b.id, 'Prices\n\nBasic $1,500');
    const plain = s.listNotes(b.id).find((n: { documentId: string | null }) => !n.documentId);
    const saved = s.saveNoteToLibrary(plain.id, null);
    assert.equal(saved.title, 'Prices');
    assert.equal(s.listNotes(b.id).every((n: { documentId: string | null }) => n.documentId), true);

    // Backup and restore into an empty account keep the items and the links.
    const backup = JSON.parse(JSON.stringify(s.exportBackup({})));
    assert.equal(backup.documents.length, 2);
    const other = fresh();
    try {
      s.importBackup(backup);
      assert.equal(s.listLibrary().length, 2);
      assert.equal(s.listLibrary().find((d: { id: string }) => d.id === cv.id).usedBy.length, 3);
    } finally {
      s.closeDb();
      rmSync(other, { recursive: true, force: true });
    }

    // Removing an item unlinks it; every profile keeps its copy.
    process.env.CP_TEST_DIR = dir;
    s.deleteLibraryItem(cv.id);
    assert.equal(s.listLibrary().length, 1);
    assert.equal(s.listNotes(a.id)[0].documentId, null);
    assert.match(s.listNotes(a.id)[0].preview, /Head of Product/);
  } finally {
    s.closeDb();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a PDF CV is saved to My info, reused as a PDF, and replaced rather than edited', async () => {
  const s = await loadStore();
  const dir = fresh();
  try {
    const a = s.createProfile('interview', 'Acme');
    const b = s.createProfile('interview', 'Globex');
    const pdf = path.join(dir, 'Jane-CV.pdf');
    const document = await PDFDocument.create(); document.addPage();
    writeFileSync(pdf, await document.save());
    assert.deepEqual(await s.addFileNotes(a.id, [pdf]), []);
    const item = s.saveNoteToLibrary(s.listNotes(a.id)[0].id, 'interview.cv');
    assert.equal(item.kind, 'pdf');
    assert.equal(item.title, 'Jane-CV.pdf');
    s.useLibraryItem(item.id, b.id);
    const [copy] = s.listNotes(b.id);
    assert.equal(copy.kind, 'pdf');
    assert.match(copy.preview, /^PDF/);
    assert.throws(() => s.updateLibraryItem(item.id, 'text'), /can't be edited/);
    const restored = JSON.parse(JSON.stringify(s.exportBackup({}))).documents[0];
    assert.equal(restored.kind, 'pdf');
  } finally {
    s.closeDb();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an existing database gains My info in place, keeping its notes', async () => {
  const s = await loadStore();
  const dir = fresh();
  try {
    // A database from before My info: notes without document_id.
    const old = new DatabaseSync(path.join(dir, 'clariprompt.db'));
    old.exec(`CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, brain TEXT NOT NULL DEFAULT '', conflicts TEXT NOT NULL DEFAULT '[]', gaps TEXT NOT NULL DEFAULT '[]', organized_at INTEGER, created_at INTEGER NOT NULL);
      CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, organized INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      INSERT INTO profiles (id, name, mode, created_at) VALUES ('p1', 'Old', 'sales', 1);
      INSERT INTO notes (profile_id, kind, title, content, created_at) VALUES ('p1', 'text', 'Prices', 'Prices: Basic $1,500', 2);`);
    old.close();
    const notes = s.listNotes('p1');
    assert.equal(notes.length, 1);
    assert.equal(notes[0].documentId, null);
    const item = s.saveNoteToLibrary(notes[0].id, 'sales.pricing');
    assert.equal(s.listLibrary()[0].id, item.id);
  } finally {
    s.closeDb();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deleting an intake profile atomically removes source memory and retains its exclusion ledger', async () => {
  const s = await loadStore(); const dir = fresh();
  try {
    const p = s.createProfile('client', 'Delete safely');
    s.actIntake(p.id, { type: 'initialize' });
    s.actIntake(p.id, { type: 'capture', operationId: 'source-op', sources: [{ id: 'source-op', profileId: p.id, kind: 'text', title: 'Rate', content: 'Rate $200', policy: { processing: 'allowed', context: true, learning: true }, revision: 1, createdAt: 1, updatedAt: 1 }] });
    assert.equal(s.getWorkflow().intelligence.facts.filter((f: any) => f.profileId === p.id).length, 1);
    s.actIntake(p.id, { type: 'forget', key: 'source:source-op', sourceIds: ['source-op'] });
    s.deleteProfile(p.id);
    const w = s.getWorkflow();
    assert.equal(w.intelligence.facts.some((f: any) => f.profileId === p.id), false);
    assert.equal(w.intelligence.profileGuards[p.id].quarantined, true);
    assert.equal(w.intelligence.intakeExclusions[p.id].length, 1);
    assert.throws(() => s.readIntake(p.id), /not found/);
  } finally { s.closeDb(); rmSync(dir, { recursive: true, force: true }); }
});
