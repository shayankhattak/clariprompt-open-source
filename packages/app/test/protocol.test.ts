import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configureService } from '../src/engine/http';
import { notes, organize, practiceFeedback, practiceQuestions, suggest, summary, translate } from '../src/engine/features';
import { SseParser } from '../src/engine/sse';

configureService({ apiBase: 'https://fixture.invalid', version: '0.1.6', authHeaders: () => ({}), onUnauthorized() {}, socketProtocols: () => undefined });
const originalFetch = globalThis.fetch;
const input = { profile: { mode: 'interview' as const, name: 'Fixture', brain: '' }, notes: [{ kind: 'text' as const, title: 'Source', content: 'Test' }], depth: 'thorough' as const };

test('stream completion requires a validated terminal event and cleans up the reader', async () => {
  try {
    for (const [body, error] of [
      ['data: {"type":"delta","text":"partial"}\n\n', 'stream_interrupted'],
      ['data: {"type":"delta","text":42}\n\n', 'invalid_response'],
      ['data: {"type":"unknown"}\n\n', 'invalid_response'],
      ['data: not json\n\ndata: {"type":"done"}\n\n', 'invalid_response'],
    ]) {
      globalThis.fetch = async () => new Response(body);
      await assert.rejects(suggest({} as never, () => {}, new AbortController().signal), { code: error });
    }
    let canceled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\ndata: {"type":"delta","text":"late"}\n\n')); },
      cancel() { canceled = true; },
    }));
    const events: unknown[] = [];
    await suggest({} as never, event => events.push(event), new AbortController().signal);
    assert.deepEqual(events, [{ type: 'done' }]);
    assert.equal(canceled, true);
    globalThis.fetch = async () => new Response('data: {"type":"error","code":"paused","message":"Paused"}\n\n');
    await suggest({} as never, event => events.push(event), new AbortController().signal);
    assert.equal(events.length, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('callback failures propagate and canceled requests never become protocol successes', async () => {
  const failure = Error('consumer failed');
  assert.throws(() => new SseParser(() => { throw failure; }).feed('data: {}\n\n'), error => error === failure);
  try {
    globalThis.fetch = async (_url, init) => { throw init?.signal?.reason; };
    const controller = new AbortController(); controller.abort();
    await assert.rejects(suggest({} as never, () => {}, controller.signal), { name: 'AbortError' });
    let canceled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n')); }, cancel() { canceled = true; } }));
    await assert.rejects(suggest({} as never, () => { throw failure; }, new AbortController().signal), error => error === failure);
    assert.equal(canceled, true);
  } finally { globalThis.fetch = originalFetch; }
});

test('every JSON AI feature rejects malformed success data before returning it to storage', async () => {
  try {
    let requests = 0;
    globalThis.fetch = async () => { requests++; return Response.json({ brain: 123 }); };
    for (const call of [() => organize(input), () => notes({} as never), () => summary({} as never), () => translate({} as never), () => practiceQuestions({} as never), () => practiceFeedback({} as never)]) {
      await assert.rejects(call(), { code: 'invalid_response' });
    }
    assert.equal(requests, 6, 'No automatic paid retries');
    globalThis.fetch = async () => Response.json({ brain: 'Organized', conflicts: [], gaps: [], futureField: true });
    assert.deepEqual(await organize(input), { brain: 'Organized', conflicts: [], gaps: [] });
  } finally { globalThis.fetch = originalFetch; }
});
