import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createFeedbackDraftStore } from '../src/main/feedback-draft';
import { createReleaseStore } from '../src/main/release-store';

test('desktop feedback drafts are isolated, bounded and removed after expiry', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'cp-feedback-')); assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir()) + path.sep)); t.after(() => rmSync(root, { recursive: true, force: true }));
  let account = 'a'; const draft = createFeedbackDraftStore(() => path.join(root, account));
  const value = { version: 1 as const, category: 'general' as const, message: 'A useful idea for the app.', expected: '', email: '', savedAt: Date.now() };
  draft.set(value); assert.deepEqual(draft.get(), value);
  account = 'b'; assert.equal(draft.get(), null); draft.set({ ...value, message: 'Account B draft' });
  account = 'a'; assert.equal(draft.get()?.message, value.message);
  assert.throws(() => draft.set({ ...value, screenshot: 'private' } as never));
  draft.set({ ...value, savedAt: Date.now() - 8 * 86400000 }); assert.equal(draft.get(), null);
  assert.throws(() => readFileSync(path.join(root, 'a', 'feedback-draft.json')));
});

test('release notes establish a fresh-install baseline and appear once after an upgrade', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'cp-releases-')); assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir()) + path.sep)); t.after(() => rmSync(root, { recursive: true, force: true }));
  const fresh = createReleaseStore(() => root, '0.1.5'); assert.equal(fresh.state().unread, false);
  const upgrade = createReleaseStore(() => root, '0.1.6'); assert.equal(upgrade.state().unread, true);
  assert.throws(() => upgrade.dismiss('0.1.5')); upgrade.dismiss('0.1.6'); assert.equal(upgrade.state().unread, false);
  const legacy = path.join(root, 'legacy'); mkdirSync(legacy); writeFileSync(path.join(legacy, 'account.json'), '{}');
  const older = createReleaseStore(() => legacy, '0.1.5'); assert.equal(older.state().unread, true); older.dismiss('0.1.5'); assert.equal(older.state().unread, false);
});
