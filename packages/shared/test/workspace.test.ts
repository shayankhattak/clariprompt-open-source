import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Commitment, WorkSource, dailyBriefing, dateInZone, commitmentProgress, groundWorkResult, searchWork, workRecords, type WorkArtifact } from '../src/workspace';
import { emptyWorkflow, reduceWorkflow, forgetWorkflowCall, mergeWorkflow, WorkflowSchema } from '../src/workflow';
import { artifactFile, artifactMailto } from '../src/workspace-export';
import { professionalContext } from '../src/intelligence';
import { parseBackup } from '../src/backup';

const connection = '10000000-0000-4000-8000-000000000001';
const artifactId = '20000000-0000-4000-8000-000000000001';
const source = (over: Partial<WorkSource> = {}) => WorkSource.parse({ id: 'proposal', kind: 'document', provider: 'local', connectionId: null, remoteId: '', group: 'document:proposal', title: 'Acme proposal', content: 'Launch deadline: 2026-12-01. Price: USD 1500.', clientId: 'acme', updatedAt: 100, importedAt: 100, ...over });
function base() {
  let s = reduceWorkflow(emptyWorkflow(), { type: 'contact', contact: { id: 'lena', name: 'Lena', email: 'lena@acme.test', company: 'Acme', profileId: null, notes: '' } });
  s = reduceWorkflow(s, { type: 'work-client', client: { id: 'acme', name: 'Acme', contactIds: ['lena'], objectives: 'Launch the website', notes: '' } });
  s = reduceWorkflow(s, { type: 'work-client', client: { id: 'beta', name: 'Beta', contactIds: [], objectives: '', notes: '' } });
  return s;
}
const artifact = (): WorkArtifact => ({ id: artifactId, revision: 0, clientId: 'acme', kind: 'proposal', title: 'Acme delivery proposal', body: 'Our quote is USD 1500.', to: '', reviewed: true, stale: false, citations: [{ id: 'proposal', title: 'Acme proposal', quote: 'Price: USD 1500.', at: 100 }], createdAt: 100, updatedAt: 100 });

test('legacy workflows gain an empty workspace; backups keep work content but never grant connector credentials', () => {
  const { workspace: _w, ...old } = emptyWorkflow();
  assert.deepEqual(WorkflowSchema.parse(old).workspace, { clients: [], sources: [], commitments: [], artifacts: [] });
  let s = base(); s = reduceWorkflow(s, { type: 'work-import', connectionId: null, group: 'document:proposal', items: [source()], complete: true });
  const backup = parseBackup({ app: 'clariprompt', version: 1, exportedAt: 1, profiles: [], documents: [], notes: [], calls: [], workflow: { ...s, workspace: { ...s.workspace, tokens: 'must be discarded' } } });
  assert.equal(backup.workflow?.workspace.sources[0].content, source().content); assert(!JSON.stringify(backup).includes('must be discarded'));
  const target = reduceWorkflow(emptyWorkflow(), { type: 'contact', contact: { ...s.contacts[0], id: 'existing' } });
  const merged = mergeWorkflow(target, s); assert.deepEqual(merged.workspace.clients[0].contactIds, ['existing']);
});

test('search, preparation and live memory keep client sources isolated and omit unconfirmed facts', () => {
  let s = base();
  for (const v of [source(), source({ id: 'beta-doc', group: 'document:beta', clientId: 'beta', title: 'Private Beta proposal', content: 'BETA_PRIVATE_PRICE USD 999.' })]) s = reduceWorkflow(s, { type: 'work-import', connectionId: v.connectionId, group: v.group, items: [v], complete: true });
  const records = workRecords(s);
  assert.equal(searchWork(records, 'proposal', 'acme').length, 1);
  assert(!professionalContext(s, 'lena@acme.test', null).includes('BETA_PRIVATE_PRICE'));
  assert(professionalContext(s, 'lena@acme.test', null).includes('USD 1500'));
  assert(!professionalContext(s, 'unknown', null).includes('USD 1500'));
});

test('source changes preserve bounded earlier excerpts, invalidate work drafts and forgetting removes quotations', () => {
  let s = base(); s = reduceWorkflow(s, { type: 'work-import', connectionId: null, group: 'document:proposal', items: [source()], complete: true });
  s = reduceWorkflow(s, { type: 'work-artifact', artifact: artifact() });
  const original = s.workspace.artifacts[0];
  s = reduceWorkflow(s, { type: 'work-import', connectionId: null, group: 'document:proposal', items: [source({ content: 'Deadline changed to 2026-12-08 because scope expanded.', updatedAt: 200, importedAt: 200 })], complete: true });
  assert(s.workspace.artifacts[0].stale); assert.equal(s.workspace.sources[0].history[0].content, source().content);
  assert.throws(() => reduceWorkflow(s, { type: 'work-artifact', artifact: { ...original, reviewed: true, stale: false }, expectedRevision: original.revision }), /changed/);
  assert(searchWork(workRecords(s), 'deadline', 'acme').some(r => r.title.startsWith('Earlier excerpt')));
  s = reduceWorkflow(s, { type: 'work-source-remove', id: 'proposal' }); assert.equal(s.workspace.sources.length, 0); assert.deepEqual(s.workspace.artifacts[0].citations, []);
});

test('commitments and tasks share completion/deadlines while reasons remain searchable', () => {
  let s = base();
  const c = Commitment.parse({ id: 'promise', title: 'Send proposal', owner: 'me', contactId: 'lena', clientId: 'acme', due: '2026-12-01', status: 'proposed', evidence: [], taskId: null, threadSourceId: null, createdAt: 1, updatedAt: 1 });
  s = reduceWorkflow(s, { type: 'work-commitment', commitment: c }); assert.equal(s.tasks.length, 0);
  s = reduceWorkflow(s, { type: 'work-commitment', commitment: { ...c, status: 'open', updatedAt: 2 } }); assert.equal(s.tasks.length, 1);
  s = reduceWorkflow(s, { type: 'work-commitment', commitment: { ...s.workspace.commitments[0], due: '2026-12-08', updatedAt: 3 }, reason: 'The client expanded the agreed scope.' });
  assert.equal(s.tasks[0].due, '2026-12-08'); assert(searchWork(workRecords(s), 'expanded scope', 'acme')[0].content.includes('client expanded'));
  s = reduceWorkflow(s, { type: 'task', task: { ...s.tasks[0], done: true } }); assert.equal(s.workspace.commitments[0].status, 'completed');
  s = reduceWorkflow(s, { type: 'remove-task', id: s.tasks[0].id }); assert.equal(s.workspace.commitments[0].taskId, null);
});

test('daily briefing uses the chosen timezone and distinguishes a later reply from completion', () => {
  let s = base(); const now = Date.UTC(2026, 10, 1, 17), zone = 'America/New_York';
  assert.equal(dateInZone(Date.UTC(2026, 10, 2, 2), zone), '2026-11-01');
  const messages = [source({ id: 'sent', kind: 'email', provider: 'google', connectionId: connection, group: 'email:thread', remoteId: 'sent', content: 'Here is the proposal.', direction: 'outgoing', updatedAt: now - 10000 }), source({ id: 'reply', kind: 'email', provider: 'google', connectionId: connection, group: 'email:thread', remoteId: 'reply', content: 'Could we review one change?', direction: 'incoming', updatedAt: now - 5000 })];
  s = reduceWorkflow(s, { type: 'work-import', connectionId: connection, group: 'email:thread', items: messages, complete: true });
  const c = Commitment.parse({ id: 'promise', title: 'Agree proposal', owner: 'me', contactId: 'lena', clientId: 'acme', due: '2026-10-31', status: 'waiting', evidence: [], taskId: null, threadSourceId: 'sent', createdAt: 1, updatedAt: 1 });
  s = reduceWorkflow(s, { type: 'work-commitment', commitment: c });
  assert(commitmentProgress(s, s.workspace.commitments[0]).includes('later incoming reply')); assert.equal(s.workspace.commitments[0].status, 'waiting');
  const items = dailyBriefing(s, [], now, zone); assert(items.some(i => i.category === 'overdue')); assert(items.some(i => i.category === 'reply')); assert(items.some(i => i.category === 'waiting'));
  s = reduceWorkflow(s, { type: 'work-import', connectionId: connection, group: 'email:thread', items: [...messages, source({ ...messages[0], id: 'new-sent', updatedAt: now })], complete: true });
  assert(!dailyBriefing(s, [], now, zone).some(i => i.category === 'reply'));
});

test('AI work results require exact source evidence and cannot invent structured due dates', () => {
  const input = [{ id: 'source', title: 'Email', kind: 'email', at: 1, content: 'I will send the proposal tomorrow.' }];
  const out = groundWorkResult({ title: 'Next steps', text: 'Review the proposal.', citations: [{ sourceId: 'source', quote: 'send the proposal tomorrow' }, { sourceId: 'fake', quote: 'approved' }], commitments: [{ title: 'Send proposal tomorrow', owner: 'me', due: '2026-12-01', sourceId: 'source', quote: 'I will send the proposal tomorrow.' }, { title: 'Invented promise', owner: 'me', due: '', sourceId: 'source', quote: 'I promise free work' }] }, input);
  assert.equal(out.citations.length, 1); assert.equal(out.commitments.length, 1); assert.equal(out.commitments[0].due, '');
});

test('client-facing exports exclude internal source quotes and email drafts require review', () => {
  const a = { ...artifact(), citations: [{ id: 'policy', title: 'Internal pricing', quote: 'Private minimum USD 900', at: 1 }] };
  assert(!artifactFile(a, 'markdown').text.includes('Private minimum'));
  const email = { ...a, kind: 'email', to: 'lena@acme.test', title: 'Our proposal', body: 'Hello Lena — here is our plan.' };
  const file = artifactFile(email, 'email'); assert.equal(file.type, 'message/rfc822'); assert(file.text.includes('X-Unsent: 1'));
  assert.throws(() => artifactFile({ ...email, reviewed: false }, 'email'), /Review/);
  assert.throws(() => artifactMailto({ ...email, stale: true }), /Review/);
  assert.throws(() => artifactMailto({ ...email, title: 'Hello\r\nBcc:other@test.dev' }), /Review/);
});

test('call summaries create reviewable commitments once, and deleting a source drops unaccepted proposals', () => {
  let s = base(); const call = { type: 'learn-call' as const, callId: 'call', profileId: null, counterpart: 'lena@acme.test', at: 1, summary: { title: 'Discovery', summary: 'Discussed scope.', brainFacts: [], myActions: ['Send proposal'], othersActions: [], followUpEmail: '' } };
  s = reduceWorkflow(s, call); s = reduceWorkflow(s, call); assert.equal(s.workspace.commitments.length, 1); assert.equal(s.workspace.commitments[0].status, 'proposed');
  assert.equal(forgetWorkflowCall(s, 'call').workspace.commitments.length, 0);
});
