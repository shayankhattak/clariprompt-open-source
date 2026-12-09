import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchWithDeadline, RequestTimeout } from '../src/http-request';

test('bounded transport aborts one stalled attempt and distinguishes caller cancellation', async () => {
  const original = globalThis.fetch;
  // Keep the test process alive; AbortSignal.timeout uses an unreferenced timer in Node.
  const alive = setInterval(() => {}, 1000);
  let attempts = 0;
  try {
    globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => {
      attempts++;
      const signal = init!.signal!;
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    await assert.rejects(fetchWithDeadline('https://fixture.invalid', {}, 20), RequestTimeout);
    const canceled = new AbortController(); canceled.abort();
    await assert.rejects(fetchWithDeadline('https://fixture.invalid', { signal: canceled.signal }), { name: 'AbortError' });
    assert.equal(attempts, 2);
  } finally { globalThis.fetch = original; clearInterval(alive); }
});
