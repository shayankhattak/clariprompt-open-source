import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyWorkflow, reduceWorkflow, prepareMeeting, mailtoDraft, type Meeting } from '../src/workflow';
import { deliveryFailure } from '../src/delivery';
import { parseBackup } from '../src/backup';
const meeting: Meeting = { id: 'meeting', eventType: 'discovery', title: 'Discovery', startsAt: 1800000000000, endsAt: 1800001800000, status: 'active', joinUrl: '', attendees: [{ name: 'Lena', email: 'lena@example.com', answers: [{ question: 'Goal?', answer: 'New website' }], cancelUrl: '', rescheduleUrl: '' }] };
test('booking refresh preserves stable contact identity, local notes and task state', () => {
  let s = reduceWorkflow(emptyWorkflow(), { type: 'import', scheduler: { connected: true, bookingUrl: 'https://example.com/book/me', syncedAt: 1, meetings: [meeting], truncated: false } });
  const c = s.contacts[0];
  s = reduceWorkflow(s, { type: 'contact', contact: { ...c, notes: 'Promised a proposal' } });
  s = reduceWorkflow(s, { type: 'import', scheduler: { connected: true, bookingUrl: 'https://example.com/book/me', syncedAt: 2, meetings: [{ ...meeting, startsAt: meeting.startsAt + 3600000 }], truncated: false } });
  assert.equal(s.contacts.length, 1); assert.equal(s.contacts[0].id, c.id); assert.equal(s.contacts[0].notes, 'Promised a proposal');
  assert(prepareMeeting(s, meeting, [], []).context.includes('New website'));
  assert(prepareMeeting(s, meeting, [], []).context.includes('Promised a proposal'));
  assert.equal(prepareMeeting(s, meeting, [], []).counterpart, 'lena@example.com');
});
test('accepting a summary action twice is idempotent and contact deletion preserves tasks', () => {
  let s = reduceWorkflow(emptyWorkflow(), { type: 'contact', contact: { id: 'contact', name: 'Lena', email: 'lena@example.com', company: '', profileId: null, notes: '' } });
  const task = { id: 'one', title: 'Send proposal', owner: 'Me', due: '2026-12-01', done: false, callId: 'call', contactId: 'contact', source: 'mine:Send proposal' };
  s = reduceWorkflow(s, { type: 'task', task }); s = reduceWorkflow(s, { type: 'task', task: { ...task, id: 'two' } });
  assert.equal(s.tasks.length, 1);
  s = reduceWorkflow(s, { type: 'remove-contact', id: 'contact' }); assert.equal(s.tasks[0].contactId, null);
});
test('follow-up drafts require review and encode recipients, subjects and booking links', () => {
  const draft = { callId: 'call', to: 'lena@example.com', subject: 'Next steps & proposal', body: 'Hello Lena', bookingUrl: 'https://example.com/book/me', reviewed: false };
  assert.throws(() => mailtoDraft(draft), /Review/);
  const uri = mailtoDraft({ ...draft, reviewed: true }); assert(uri.includes('subject=Next%20steps%20%26%20proposal')); assert(decodeURIComponent(uri).includes('Book our next meeting: https://example.com/book/me'));
  assert.throws(() => mailtoDraft({ ...draft, reviewed: true, subject: 'Hi\nBcc:other@example.com' }), /one line/);
});
test('delivery retry backoff is bounded and permanent failures stop immediately', () => {
  let j = { id: 'id', callId: 'call', target: 'webhook' as const, destination: 'hash', status: 'pending' as const, attempts: 0, nextAt: 0, error: '' };
  const retry = deliveryFailure(j, 'Timeout', true, 100); assert.equal(retry.nextAt, 15100); assert.equal(retry.status, 'pending');
  assert.equal(deliveryFailure(j, 'Forbidden', false, 100).status, 'failed');
  assert.equal(deliveryFailure({ ...j, attempts: 7 }, 'Timeout', true, 100).status, 'failed');
});
test('portable backups preserve contacts, task deadlines and reviewed drafts, rejecting malformed records before import', () => {
  const workflow = emptyWorkflow();
  workflow.tasks.push({ id: 'task', callId: null, contactId: null, title: 'Proposal', owner: 'Me', due: '2026-12-01', done: true, source: '' });
  workflow.followUps.push({ callId: 'call', to: 'lena@example.com', subject: 'Proposal', body: 'Reviewed wording', bookingUrl: 'https://example.com/book/me', reviewed: true });
  const backup = { app: 'clariprompt', version: 1, exportedAt: 1, profiles: [], documents: [], notes: [], calls: [], workflow };
  assert.deepEqual(parseBackup(backup).workflow, workflow);
  assert.throws(() => parseBackup({ ...backup, workflow: { ...workflow, tasks: [{ ...workflow.tasks[0], due: '2026-02-31' }] } }), /invalid/);
});
