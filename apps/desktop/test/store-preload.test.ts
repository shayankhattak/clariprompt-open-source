import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';

test('both desktop distribution channels use local workspaces without purchases', async () => {
  for (const store of [true, false]) {
    const result = await build({ entryPoints: ['src/main/preload.ts'], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], write: false, define: { __STORE_BUILD__: JSON.stringify(store) } });
    let bridge: any;
    const opened: unknown[][] = [];
    runInNewContext(result.outputFiles[0].text, { require: (name: string) => {
      assert.equal(name, 'electron');
      return {contextBridge:{exposeInMainWorld: (name: string, api: unknown) => { assert.equal(name, 'clariprompt'); bridge=api; }}, ipcRenderer:{invoke: async (...args: unknown[]) => { opened.push(args); }}};
    }});
    assert.equal(bridge.platform.kind, 'desktop');
    assert.equal(bridge.platform.payments, false);
    assert.equal(bridge.platform.local, true);
    assert.equal(typeof bridge.account.verify, 'function');
    assert.equal(typeof bridge.live.start, 'function');
    await bridge.web.open('report');
    assert.deepEqual(opened, [['web:open', 'report']]); // no private call or AI text is forwarded automatically
  }
});
