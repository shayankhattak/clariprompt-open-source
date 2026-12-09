import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BusinessPolicySchema, counterpartKeys, liveSignals, professionalContext, relevantPolicies, resolveContact, supportedSignals, type BusinessPolicy } from '../src/intelligence';
import { emptyWorkflow, forgetWorkflowCall, mergeWorkflow, reduceWorkflow, WorkflowSchema, type WorkflowState } from '../src/workflow';
import { parseBackup } from '../src/backup';

const contact = { id: 'lena', name: 'Lena', email: 'lena@example.com', company: 'Acme', profileId: null, notes: '' };
const base = () => reduceWorkflow(emptyWorkflow(), { type: 'contact', contact });
const policy: BusinessPolicy = { id: 'pricing', service: 'Consulting', contactId: null, profileId: 'sales', currency: 'USD', unit: 'hour', target: 150, minimum: 100, maxDiscount: 10, objectives: 'Annual contract', rules: 'Require a deposit' };
const learned = { type: 'learn-call' as const, callId: 'call', profileId: 'sales', counterpart: contact.email, at: 1000, summary: { title: 'Discovery', summary: 'Discussed a website', brainFacts: ['I lead a team of four.'], myActions: ['Send proposal by 2026-12-01'], othersActions: ['Lena: share requirements'], followUpEmail: 'Thanks. I will send a proposal.' } };

test('context budgets never transmit a partial memory or negotiation rule', () => {
  let s = reduceWorkflow(base(), { type: 'business-policy', policy: { ...policy, rules: 'Long policy '.repeat(200) + 'Do not agree without approval.' } });
  const brief = professionalContext(s, contact.email, 'sales', 500);
  assert.match(brief, /Do not propose binding prices or terms/);
  assert.doesNotMatch(brief, /Long policy|minimum 100/);
  s = reduceWorkflow(base(), { type: 'memory-fact', fact: { id: 'long', kind: 'background', label: 'Long fact', value: 'An old assertion '.repeat(60) + 'is not current.', status: 'confirmed', contactId: null, profileId: null, callId: null, updatedAt: 10 } });
  s = reduceWorkflow(s, { type: 'memory-fact', fact: { id: 'short', kind: 'background', label: 'Current', value: 'Small complete fact', status: 'confirmed', contactId: null, profileId: null, callId: null, updatedAt: 1 } });
  const small = professionalContext(s, '', null, 180);
  assert.doesNotMatch(small, /old assertion/); assert.match(small, /Small complete fact/); assert(small.length <= 180);
});

test('old workflow and portable backups acquire safe intelligence defaults', () => {
  const { intelligence: _i, followUpDeliveries: _d, ...old } = emptyWorkflow();
  const state = WorkflowSchema.parse(old);
  assert.deepEqual(state.intelligence.followUpContacts, []);
  assert.equal(state.intelligence.automation.captureTasks, false);
  assert.equal(state.intelligence.automation.draftFollowUps, true);
  const parsed = parseBackup({ app: 'clariprompt', version: 1, exportedAt: 1, profiles: [], documents: [], notes: [], calls: [], workflow: old });
  assert.deepEqual(parsed.workflow, state);
});

test('only confirmed memory in the matching client and profile scope enters the AI context', () => {
  let s = base();
  for (const [id, status, contactId, profileId, value] of [
    ['good', 'confirmed', 'lena', 'sales', 'Relevant fact'], ['pending', 'proposed', 'lena', 'sales', 'Unreviewed claim'],
    ['other', 'confirmed', null, 'interview', 'Interview only'], ['global', 'confirmed', null, null, 'Global background'],
  ] as const) s = reduceWorkflow(s, { type: 'memory-fact', fact: { id, kind: 'background', label: id, value, status, contactId, profileId, callId: null, updatedAt: 1 } });
  const brief = professionalContext(s, 'LENA@example.com', 'sales');
  assert(brief.includes('Relevant fact')); assert(brief.includes('Global background'));
  assert(!brief.includes('Unreviewed claim')); assert(!brief.includes('Interview only'));
  assert(!professionalContext(s, 'someone else', 'sales').includes('Relevant fact'));
  assert.equal(resolveContact(s, 'Acme')?.id, contact.id);
  s = reduceWorkflow(s, { type: 'contact', contact: { ...contact, id: 'duplicate', email: 'other@example.com' } });
  assert.equal(resolveContact(s, 'Lena'), undefined); assert.equal(resolveContact(s, contact.email)?.id, contact.id);
  assert.deepEqual(counterpartKeys(s, 'Lena'), []);
});

test('specific client policies override defaults and pricing checks preserve currency, unit and finality', () => {
  let s = reduceWorkflow(base(), { type: 'business-policy', policy });
  s = reduceWorkflow(s, { type: 'business-policy', policy: { ...policy, id: 'client-price', contactId: contact.id, minimum: 80 } });
  assert.equal(relevantPolicies(s, contact.email, 'sales')[0].minimum, 80);
  assert.equal(relevantPolicies(s, 'elsewhere', 'sales')[0].minimum, 100);
  const line = { id: 'line', source: 'me' as const, final: true, text: 'I can offer USD 60 per hour with a 20% discount.' };
  const signals = liveSignals(s, contact.email, 'sales', [line]);
  assert.equal(signals.length, 2); assert(signals[0].text.includes('minimum of 80'));
  for (const text of ['EUR 60 per hour', 'CAD $60 per hour', 'USD 60 per day', 'USD 60', 'USD 100 per hour']) assert.equal(liveSignals(s, contact.email, 'sales', [{ ...line, text }]).length, 0, text);
  assert.equal(liveSignals(s, contact.email, 'sales', [{ ...line, text: 'I can do this for USD 60 per hour' }]).length, 1);
  assert.equal(liveSignals(s, contact.email, 'sales', [{ ...line, final: false }]).length, 0);
  s = reduceWorkflow(s, { type: 'dismiss-signal', id: signals[0].id });
  assert.equal(liveSignals(s, contact.email, 'sales', [line]).length, 1);
  assert.equal(BusinessPolicySchema.safeParse({ ...policy, minimum: 200 }).success, false);
});

test('only transcript-supported AI signals are retained', () => {
  const supported = { kind: 'opportunity' as const, text: 'Ask about ongoing maintenance.', evidence: 'We need maintenance', suggestion: 'Ask what support they need.' };
  assert.deepEqual(supportedSignals([supported, { ...supported, evidence: 'We agreed to buy a contract' }], [{ text: 'We need maintenance after launch.' }]), [supported]);
});

test('learning is idempotent, requires fact review, preserves edits and respects forgetting', () => {
  let s = base();
  s = reduceWorkflow(s, { type: 'intelligence-options', options: { learnFromCalls: true, captureTasks: true, draftFollowUps: true } });
  s = reduceWorkflow(s, learned);
  assert.equal(s.intelligence.facts[0].status, 'proposed');
  assert.equal(s.tasks[0].due, '2026-12-01'); assert.equal(s.tasks.length, 2);
  assert.equal(s.followUps[0].reviewed, false); assert.equal(s.followUpDeliveries.length, 0);
  s = reduceWorkflow(s, { type: 'task', task: { ...s.tasks[0], done: true } });
  s = reduceWorkflow(s, { type: 'follow-up', draft: { ...s.followUps[0], body: 'My edited email', reviewed: true } });
  const id = s.intelligence.facts[0].id;
  s = reduceWorkflow(s, { type: 'forget-fact', id });
  s = reduceWorkflow(s, learned);
  assert.equal(s.intelligence.facts.length, 0); assert.equal(s.tasks.length, 2); assert(s.tasks.find(t => t.owner === 'Me')?.done);
  assert.equal(s.followUps[0].body, 'My edited email');
  s = reduceWorkflow(s, { ...learned, summary: { ...learned.summary, brainFacts: ['A different fact'] } });
  assert.equal(new Set(s.intelligence.facts.map(f => f.id)).size, s.intelligence.facts.length);
  assert.equal(forgetWorkflowCall(s, 'call').intelligence.facts.length, 0);
  const removed = reduceWorkflow(s, { type: 'remove-contact', id: contact.id });
  assert.equal(removed.intelligence.facts.length, 0);
});

test('automatic email needs prior per-client consent and a booking; backups never replay sends', () => {
  let s = reduceWorkflow(base(), { type: 'follow-up-consent', contactId: contact.id, enabled: true });
  s = reduceWorkflow(s, { type: 'link', callId: 'call', contactId: contact.id, meetingId: 'booking' });
  const future = { ...learned, at: Date.now() + 1 };
  s = reduceWorkflow(s, future);
  assert.equal(s.followUpDeliveries.length, 1); assert.equal(s.followUpDeliveries[0].status, 'pending');
  s = reduceWorkflow(s, future); assert.equal(s.followUpDeliveries.length, 1);
  const merged = mergeWorkflow(emptyWorkflow(), s);
  assert.deepEqual(merged.intelligence.followUpContacts, []); assert.deepEqual(merged.followUpDeliveries, []);
  assert.equal(merged.followUps.length, 1);
  s = reduceWorkflow(s, { type: 'follow-up-consent', contactId: contact.id, enabled: false });
  assert.equal(s.followUpDeliveries[0].status, 'canceled');
  assert.equal(forgetWorkflowCall(s, 'call').followUpDeliveries.length, 0);
  let older = reduceWorkflow(base(), { type: 'follow-up-consent', contactId: contact.id, enabled: true });
  older = reduceWorkflow(older, { type: 'link', callId: 'call', contactId: contact.id, meetingId: 'booking' });
  older = reduceWorkflow(older, learned);
  assert.equal(older.followUps.length, 1); assert.equal(older.followUpDeliveries.length, 0, 'summarizing a call from before consent must not send it');
});
