import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createLocalRuntime } from '../src/local-runtime';
import { DevMockProvider } from '../src/dev-mock';
import type { SuggestEvent } from '@clariprompt/shared/api';

const suggestion = () => ({ requestId: randomUUID(), tier: 'fast', trigger: 'manual', profile: { mode: 'interview', brain: 'I build web applications.' }, lines: [{ source: 'them', text: 'Tell me about yourself.', at: Date.now() }], style: 'simple', webSearch: false });

test('live answers stream to completion without an account, credits or server', async () => {
  const events: SuggestEvent[] = [];
  const runtime = createLocalRuntime({ provider: () => new DevMockProvider() });
  await runtime.stream('/v1/suggest', suggestion(), event => events.push(event), new AbortController().signal);
  assert.ok(events.some(event => event.type === 'delta'));
  assert.equal(events.at(-1)?.type, 'done');
});
test('cancellation prevents provider initialization', async () => {
  let calls = 0;
  const runtime = createLocalRuntime({ provider: () => { calls++; return new DevMockProvider(); } });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runtime.stream('/v1/suggest', suggestion(), () => {}, controller.signal));
  assert.equal(calls, 0);
});

test('unknown hosted routes never fall back to the network or initialize a provider', async () => {
  let providers = 0;
  const runtime = createLocalRuntime({ provider: () => { providers++; return new DevMockProvider(); } });
  for (const route of ['/v1/account', '/v1/auth/code', '/v1/account/follow-ups', 'https://api.example.test/v1/summary']) {
    await assert.rejects(runtime.request(route, { method: 'POST', body: {} }), /unavailable|user-operated/);
  }
  assert.equal(providers, 0);
});
test('malformed input is refused before calling the provider', async () => {
  let calls = 0; const runtime = createLocalRuntime({ provider: () => { calls++; return new DevMockProvider(); } });
  await assert.rejects(runtime.request('/v1/summary', { method: 'POST', body: { requestId: randomUUID() } }));
  assert.equal(calls, 0);
});
test('voice conversations run locally and duplicate AI request ids are refused', async () => {
  const runtime = createLocalRuntime({ provider: () => new DevMockProvider() });
  const started = await runtime.request('/v1/voice-style/start', { method: 'POST', body: { requestId: randomUUID(), confirm: true, maxCredits: 60 } }) as { sessionRef: string; question: string };
  const body = { sessionRef: started.sessionRef, requestId: randomUUID(), answers: [{ question: started.question, answer: 'I enjoy reading and walking with friends.' }] };
  const result = await runtime.request('/v1/voice-style/turn', { method: 'POST', body }) as { question: string };
  assert.ok(result.question);
  await assert.rejects(runtime.request('/v1/voice-style/turn', { method: 'POST', body }), /already sent/);
  await runtime.request('/v1/voice-style/end', { method: 'POST', body: { sessionRef: started.sessionRef } });
  await assert.rejects(runtime.request('/v1/voice-style/draft', { method: 'POST', body: { ...body, requestId: randomUUID() } }), /new style/);
});
