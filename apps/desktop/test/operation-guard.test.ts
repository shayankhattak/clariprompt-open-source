import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AccountOperationGuard } from '../src/main/operation-guard';

test('account changes cannot cross an in-flight content operation or its persistence', async () => {
  const guard = new AccountOperationGuard();
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  let identity = 'A';
  const saved: string[] = [];
  const operation = guard.run(async () => { await ready; saved.push(identity); });
  await assert.rejects(guard.change(() => { identity = 'B'; }), /current operation/);
  release(); await operation;
  assert.deepEqual(saved, ['A']);
  await guard.change(() => { identity = 'B'; });
  assert.equal(identity, 'B');
});

test('account transition closes long-lived listeners and blocks new work until complete', async () => {
  const guard = new AccountOperationGuard();
  let release!: () => void;
  let cleaned = false;
  guard.onChange(async () => { if (cleaned) return; await new Promise<void>(resolve => { release = resolve; }); cleaned = true; });
  const changed = guard.change(() => { assert.equal(cleaned, true); });
  await assert.rejects(guard.run(() => 'content'), /account is changing/);
  release(); await changed;
  await assert.rejects(guard.run(() => { throw new Error('provider failed'); }), /provider failed/);
  await guard.change(() => undefined);
});

test('automatic revocation waits for original-account saves and refuses new work meanwhile', async () => {
  const guard = new AccountOperationGuard();
  let identity = 'A';
  await guard.run(async () => {
    guard.afterOperations(() => { identity = 'signed-out'; });
    await assert.rejects(guard.run(() => undefined), /account is changing/);
    assert.equal(identity, 'A');
  });
  assert.equal(identity, 'signed-out');
});
