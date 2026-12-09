import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProfessionalWorkspace } from '../src/engine/workspace';
import { configureService } from '../src/engine/http';
import { emptyWorkflow, reduceWorkflow, type WorkflowAction } from '@clariprompt/shared/workflow';
import { WorkSource } from '@clariprompt/shared/workspace';
import type { AppSettings } from '@clariprompt/shared/types';
const connectionId = '10000000-0000-4000-8000-000000000001';
function fixture() {
  let state = emptyWorkflow(), valid = true;
  for (const id of ['acme', 'beta']) state = reduceWorkflow(state, { type: 'work-client', client: { id, name: id, contactIds: [], objectives: '', notes: '' } });
  const act = async (a: WorkflowAction) => { state = reduceWorkflow(state, a); return state; };
  const api = createProfessionalWorkspace({ get: async () => state, act, listCalls: async () => [], getCall: async () => { throw Error('not found'); }, settings: async () => ({ tier: 'fast', proDepth: 'balanced' } as AppSettings), connect: async () => {}, exportArtifact: async () => true, valid: () => valid });
  configureService({ apiBase: 'https://fixture.invalid', version: 'test', authHeaders: () => ({ authorization: 'Bearer fixture' }), onUnauthorized: () => {}, socketProtocols: () => undefined });
  return { api, get: () => state, act, invalidate: () => { valid = false; } };
}
const email = (over: Partial<WorkSource> = {}) => WorkSource.parse({ id: 'message', kind: 'email', provider: 'google', connectionId, remoteId: 'message', group: 'email:thread', clientId: 'acme', title: 'Acme scope', content: 'We agreed the launch deadline.', updatedAt: 1000, importedAt: 1000, from: 'client@acme.test', to: ['me@test.dev'], direction: 'incoming', ...over });

test('workspace assistance uploads only the selected client scope with bounded excerpts', async () => {
  const f = fixture(), original = globalThis.fetch;
  await f.act({ type: 'work-import', connectionId, group: 'email:thread', items: [email()], complete: true });
  await f.act({ type: 'work-import', connectionId, group: 'email:beta', items: [email({ id: 'beta-message', group: 'email:beta', clientId: 'beta', title: 'Beta secret', content: 'BETA_PRIVATE_CONTENT' })], complete: true });
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)); assert.equal(body.sources.length, 1); assert(!JSON.stringify(body).includes('BETA_PRIVATE_CONTENT')); assert(body.sources.every((s: { content: string }) => s.content.length <= 10000));
    return Response.json({ title: 'Deadline', text: 'Review the agreement.', citations: [{ sourceId: body.sources[0].id, quote: 'launch deadline' }], commitments: [] });
  };
  try { const result = await f.api.assist({ operation: 'answer', question: 'What is the launch deadline?', clientId: 'acme' }); assert.equal(result.sources.length, 1); }
  finally { globalThis.fetch = original; }
});
test('source refresh cannot recreate a source forgotten while the remote read was in flight', async () => {
  const f = fixture(), original = globalThis.fetch;
  await f.act({ type: 'work-import', connectionId, group: 'email:thread', items: [email()], complete: true });
  let release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
  globalThis.fetch = async () => { started(); await waiting; return Response.json({ items: [email({ content: 'Updated message' })], complete: true }); };
  try {
    const refresh = f.api.refreshSource('message'); await ready;
    await f.act({ type: 'work-group-remove', connectionId, group: 'email:thread' }); release();
    await assert.rejects(refresh, /forgotten/); assert.equal(f.get().workspace.sources.length, 0);
  } finally { release(); globalThis.fetch = original; }
});
test('refresh preserves an explicit unassignment, including new messages in the selected thread', async () => {
  const f = fixture(), original = globalThis.fetch;
  await f.act({ type: 'work-import', connectionId, group: 'email:thread', items: [email()], complete: true });
  globalThis.fetch = async () => {
    await f.act({ type: 'work-import', connectionId, group: 'email:thread', items: [email({ clientId: null })], complete: true });
    return Response.json({ items: [email(), email({ id: 'reply', remoteId: 'reply' })], complete: true });
  };
  try { await f.api.refreshSource('message'); assert(f.get().workspace.sources.every(s => s.clientId === null)); }
  finally { globalThis.fetch = original; }
});
test('briefing refresh reads selected thread groups once and cannot cross an invalidated account', async () => {
  const f = fixture(), original = globalThis.fetch; let reads = 0;
  await f.act({ type: 'work-import', connectionId, group: 'email:thread', items: [email(), email({ id: 'reply', remoteId: 'reply' })], complete: true });
  globalThis.fetch = async () => { reads++; return Response.json({ items: [email()], complete: true }); };
  try {
    const sync = await f.api.syncSources(); assert.equal(sync.checked, 1); assert.equal(reads, 1);
    f.invalidate(); await assert.rejects(f.api.records(), /account changed/); assert.equal(reads, 1);
  } finally { globalThis.fetch = original; }
});
