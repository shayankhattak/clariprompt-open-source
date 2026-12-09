import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const nativeRequire = createRequire(import.meta.url);
async function fixture(store: boolean, feed: boolean) {
  const bundle = await build({ entryPoints: ['src/main/updater.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['electron', 'electron-updater', '@clariprompt/app/engine/http'], supported: { 'dynamic-import': false } });
  const opened: string[] = [], events: unknown[] = [];
  let requests = 0, updaterImports = 0, installs = 0, fail = false;
  let release: Record<string, unknown> = { tag_name: 'desktop-v9.0.0' };
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => { updater.emit('checking-for-update'); updater.emit('update-not-available'); },
    quitAndInstall: () => { installs++; },
  });
  const module = { exports: {} as Record<string, any> };
  runInNewContext(bundle.outputFiles[0].text, {
    module, exports: module.exports,
    process: { windowsStore: store, resourcesPath: '/app/resources', env: {} },
    AbortSignal,
    fetch: async (url: string) => { assert.equal(url, 'https://api.github.com/repos/shayankhattak/clariprompt-open-source/releases/latest'); requests++; if (fail) throw Error('offline'); return { ok: true, status: 200, json: async () => release }; },
    setInterval: () => ({ unref() {} }),
    require(name: string) {
      if (name === 'electron') return { app: { isPackaged: true, getVersion: () => '0.1.4' }, shell: { openExternal: async (url: string) => { opened.push(url); } } };
      if (name === 'node:fs') return { existsSync: () => feed };
      if (name === 'electron-updater') { updaterImports++; return { autoUpdater: updater }; }
      if (name === '@clariprompt/app/engine/http') throw Error('The updater must not import a hosted ClariPrompt client');
      return nativeRequire(name);
    },
  });
  const api = module.exports;
  await api.startUpdater((state: unknown) => events.push(state));
  await api.checkForUpdate();
  return { api, opened, events, updater, requests: () => requests, imports: () => updaterImports, installs: () => installs, fail: () => { fail = true; }, release: (next: Record<string, unknown>) => { release = next; } };
}

test('Store updater opens only the fixed Store page and needs no hosted metadata', async () => {
  const f = await fixture(true, true);
  assert.equal(f.api.updatesConfigured(), false, 'Store package never loads an installer feed');
  assert.equal(f.imports(), 0);
  assert.equal(f.api.updateState().channel, 'store');
  assert.equal(f.api.updateState().available, undefined);
  assert.equal(f.requests(), 0);
  assert.equal(f.api.updateState().currentVersion, '0.1.4');
  await f.api.installUpdate();
  assert.ok(f.opened.every(url => url === 'ms-windows-store://pdp/?ProductId=9MTT671BZ9L3'));
  const a = f.api.checkForUpdate(), b = f.api.checkForUpdate();
  assert.equal(a, b, 'concurrent checks share one request');
  await a;
  assert.equal(f.api.updateState().available, undefined);
  assert.ok(f.api.updateState().checkedAt);
  assert.equal(f.requests(), 0);
});

test('signed installer reports download progress and installs only after download', async () => {
  const f = await fixture(false, true);
  assert.equal(f.api.updateState().supported, true);
  assert.equal(f.api.updateState().channel, 'installer');
  assert.equal((f.updater as any).allowDowngrade, false);
  await assert.rejects(f.api.installUpdate(), /downloading/);
  f.updater.emit('update-available', { version: '0.2.0' });
  f.updater.emit('download-progress', { percent: 42.5 });
  assert.equal(f.api.updateState().progress, 42.5);
  f.updater.emit('download-progress', { percent: 120 });
  assert.equal(f.api.updateState().progress, 100);
  await f.api.checkForUpdate(); assert.equal(f.api.updateState().status, 'downloading');
  f.updater.emit('update-downloaded', { version: '0.2.0' });
  f.updater.emit('error', Error('late check failure'));
  assert.equal(f.api.updateState().status, 'ready', 'downloaded update survives a later check error');
  await f.api.installUpdate(); assert.equal(f.installs(), 1);
  const snapshot = f.api.updateState(); snapshot.status = 'error';
  assert.equal(f.api.updateState().status, 'ready', 'external state readers cannot mutate the updater');
});

test('manual builds check GitHub releases and open GitHub downloads', async () => {
  const f = await fixture(false, false);
  assert.equal(f.api.updateState().channel, 'manual');
  assert.equal(f.api.updateState().available, '9.0.0');
  await f.api.installUpdate(); assert.deepEqual(f.opened, ['https://github.com/shayankhattak/clariprompt-open-source/releases']);
  f.release({ tag_name: 'not-a-version' }); await f.api.checkForUpdate(); assert.equal(f.api.updateState().status, 'error');
  f.fail(); await f.api.checkForUpdate(); assert.equal(f.api.updateState().status, 'error');
});
