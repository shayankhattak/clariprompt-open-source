import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProviderStore } from '../src/main/provider-store';

function fixture(t: TestContext) {
  const directory = mkdtempSync(path.join(tmpdir(), 'clariprompt-vault-'));
  t.after(() => { for (const name of readdirSync(directory)) unlinkSync(path.join(directory, name)); rmdirSync(directory); });
  let available = true, changes = 0;
  const options = { directory: () => directory, available: () => available,
    encrypt: (text: string) => Buffer.from(text).toString('base64'), decrypt: (text: string) => Buffer.from(text, 'base64').toString(),
    onChange: () => { changes++; } };
  return { directory, options, store: createProviderStore(options), unavailable: () => { available = false; }, changes: () => changes };
}
test('encrypted keys survive restart without entering public status or plaintext storage', t => {
  const f = fixture(t), key = 'fixture-anthropic-key-for-tests';
  const status = f.store.save({ anthropicKey: key, storage: 'encrypted' });
  assert.equal(status.anthropic, true);
  assert.equal(JSON.stringify(status).includes(key), false);
  assert.equal(readFileSync(path.join(f.directory, 'providers.v1.json'), 'utf8').includes(key), false);
  assert.equal(createProviderStore(f.options).get('anthropic'), key);
});
test('session-only storage removes ciphertext and does not restore keys after restart', t => {
  const f = fixture(t), key = 'fixture-deepgram-key-for-tests';
  f.store.save({ deepgramKey: key });
  f.store.save({ storage: 'session' });
  assert.equal(f.store.get('deepgram'), key);
  const disk = JSON.parse(readFileSync(path.join(f.directory, 'providers.v1.json'), 'utf8'));
  assert.equal(disk.deepgram, undefined);
  assert.equal(createProviderStore(f.options).get('deepgram'), undefined);
});
test('deletion persists and invalidates active provider operations', t => {
  const f = fixture(t);
  f.store.save({ anthropicKey: 'fixture-anthropic-key-for-tests' });
  f.store.remove('anthropic');
  assert.equal(f.store.status().anthropic, false);
  assert.equal(createProviderStore(f.options).get('anthropic'), undefined);
  assert.equal(f.changes(), 2);
});
test('unavailable encryption never silently writes plaintext, but permits session-only replacement', t => {
  const f = fixture(t);
  f.store.save({ anthropicKey: 'fixture-anthropic-key-for-tests' });
  f.unavailable();
  assert.throws(() => f.store.get('anthropic'), /unavailable/);
  assert.throws(() => f.store.save({ deepgramKey: 'fixture-deepgram-key-for-tests' }), /unavailable/);
  f.store.save({ anthropicKey: 'fixture-replacement-key-for-tests', storage: 'session' });
  assert.equal(f.store.get('anthropic'), 'fixture-replacement-key-for-tests');
  assert.equal(createProviderStore(f.options).get('anthropic'), undefined);
});
test('corrupt or unrecognized credential input is refused without overwriting the vault', t => {
  const f = fixture(t);
  assert.throws(() => f.store.save({ anthropicKey: 'fixture-anthropic-key-for-tests', endpoint: 'https://example.test' }));
  writeFileSync(path.join(f.directory, 'providers.v1.json'), '{broken');
  assert.throws(() => f.store.save({ anthropicKey: 'fixture-anthropic-key-for-tests' }), /could not be read/);
  assert.equal(readFileSync(path.join(f.directory, 'providers.v1.json'), 'utf8'), '{broken');
});
