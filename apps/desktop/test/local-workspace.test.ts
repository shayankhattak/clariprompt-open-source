import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLocalWorkspace } from '../src/main/local-workspace-store';

function fixture(t: TestContext) {
  const directory = mkdtempSync(path.join(tmpdir(), 'clariprompt-workspace-'));
  t.after(() => { const target = path.resolve(directory); assert.ok(target.startsWith(path.resolve(tmpdir()) + path.sep)); assert.ok(path.basename(target).startsWith('clariprompt-workspace-')); rmSync(target, { recursive: true, force: true }); });
  return directory;
}
test('fresh workspaces need no session and persist consent locally', t => {
  const root = fixture(t), workspace = createLocalWorkspace(() => root);
  assert.equal(workspace.directory(), path.join(root, 'local'));
  workspace.acknowledge(1);
  assert.equal(createLocalWorkspace(() => root).consent(), 1);
});
test('last account data is reused without decrypting or modifying its old session', t => {
  const root = fixture(t), email = 'fixture@example.test';
  const hash = createHash('sha256').update(email).digest('hex');
  const folder = path.join(root, 'accounts', hash); mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'keep.txt'), 'existing history');
  const legacy = JSON.stringify({ email, token: 'unreadable-retired-session' }); writeFileSync(path.join(root, 'account.json'), legacy);
  const workspace = createLocalWorkspace(() => root);
  assert.equal(workspace.directory(), folder);
  assert.equal(readFileSync(path.join(root, 'account.json'), 'utf8'), legacy);
  assert.equal(readFileSync(path.join(folder, 'keep.txt'), 'utf8'), 'existing history');
});
test('multiple former accounts are not silently merged or selected', t => {
  const root = fixture(t);
  for (const hash of ['a'.repeat(64), 'b'.repeat(64)]) mkdirSync(path.join(root, 'accounts', hash), { recursive: true });
  assert.equal(createLocalWorkspace(() => root).directory(), path.join(root, 'local'));
});
test('a tampered workspace path cannot escape the app directory', t => {
  const root = fixture(t); writeFileSync(path.join(root, 'workspace.v1.json'), JSON.stringify({ version: 1, directory: '../outside', consentAck: 0 }));
  assert.throws(() => createLocalWorkspace(() => root).directory());
});
