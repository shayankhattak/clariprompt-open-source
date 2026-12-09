import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FollowUpDispatcher } from '../src/engine/follow-ups';
import { configureService } from '../src/engine/http';
import { emptyWorkflow, reduceWorkflow, type WorkflowAction } from '@clariprompt/shared/workflow';

const callId = '10000000-0000-4000-8000-000000000001', bookingId = '20000000-0000-4000-8000-000000000001';
function fixture() {
  let state = emptyWorkflow();
  const act = async (a: WorkflowAction) => { state = reduceWorkflow(state, a); return state; };
  state = reduceWorkflow(state, { type: 'contact', contact: { id: 'client', name: 'Client', email: 'client@example.com', company: '', profileId: null, notes: '' } });
  state = reduceWorkflow(state, { type: 'follow-up-consent', contactId: 'client', enabled: true });
  state = reduceWorkflow(state, { type: 'link', callId, meetingId: bookingId, contactId: 'client' });
  state = reduceWorkflow(state, { type: 'follow-up', draft: { callId, to: 'client@example.com', subject: 'Next steps', body: 'Thanks.', bookingUrl: '', reviewed: false } });
  state = reduceWorkflow(state, { type: 'follow-up-delivery', delivery: { callId, status: 'pending', attempts: 0, nextAt: 0, error: '' } });
  configureService({ apiBase: 'https://test.invalid', version: 'test', authHeaders: () => ({ authorization: 'Bearer fixture' }), onUnauthorized: () => {}, socketProtocols: () => undefined });
  return { get: async () => state, act };
}
test('follow-up dispatcher queues once and leaves server delivery durable', async () => {
  const original = globalThis.fetch, f = fixture(); let calls = 0;
  globalThis.fetch = async (_url, init) => { calls++; assert.equal(JSON.parse(String(init?.body)).approved, true); return Response.json({ status: 'pending' }); };
  try {
    const dispatcher = new FollowUpDispatcher(f.get, f.act);
    await Promise.all([dispatcher.flush(), dispatcher.flush()]); await dispatcher.flush();
    assert.equal(calls, 1); assert.equal((await f.get()).followUpDeliveries[0].status, 'queued');
  } finally { globalThis.fetch = original; }
});
test('dispatcher rechecks client consent and account identity before uploading any draft', async () => {
  const original = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ status: 'pending' }); };
  try {
    const f = fixture();
    await f.act({ type: 'follow-up-consent', contactId: 'client', enabled: false });
    await new FollowUpDispatcher(f.get, f.act).flush(); assert.equal(calls, 0);
    const second = fixture(); let valid = true, reads = 0;
    const get = async () => { if (++reads === 2) valid = false; return second.get(); };
    await new FollowUpDispatcher(get, second.act, () => valid).flush(); assert.equal(calls, 0);
  } finally { globalThis.fetch = original; }
});
test('failed queue upload keeps a bounded local retry without leaking provider errors', async () => {
  const original = globalThis.fetch, f = fixture();
  globalThis.fetch = async () => { throw Error('private email content'); };
  try {
    await new FollowUpDispatcher(f.get, f.act).flush();
    const job = (await f.get()).followUpDeliveries[0];
    assert.equal(job.status, 'pending'); assert.equal(job.attempts, 1); assert(job.nextAt > Date.now()); assert(!job.error.includes('private'));
  } finally { globalThis.fetch = original; }
});
test('cancellation between the initial queue scan and the final read prevents upload', async () => {
  const original = globalThis.fetch, f = fixture(); let calls = 0, reads = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ status: 'pending' }); };
  try {
    const get = async () => {
      if (++reads === 2) {
        const job = (await f.get()).followUpDeliveries[0];
        await f.act({ type: 'follow-up-delivery', delivery: { ...job, status: 'canceled' } });
      }
      return f.get();
    };
    await new FollowUpDispatcher(get, f.act).flush(); assert.equal(calls, 0);
  } finally { globalThis.fetch = original; }
});
