import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IntakeBundle, IntakeCapacityError, IntakeSource, changedSources, cloneIntake, defaultUsePolicy, eligibleSources, legacyIntake, newIntake, questionKey, selectIntakeContext, sourceFingerprint, stageIntake, transitionIntake } from '../src/intake';
import { replaceSection, splitSections } from '../src/markdown-sections';
import { reconcileIntakeMemory, removeProfileMemory } from '../src/intake-memory';
import { emptyWorkflow, reduceWorkflow, mergeWorkflow } from '../src/workflow';
import { professionalContext, learnCall } from '../src/intelligence';
import { brainForUse } from '../src/profile-brain';
import { parseBackup } from '../src/backup';

const source = (id = 's', content = 'I build Shopify stores', overrides: Partial<IntakeSource> = {}) => IntakeSource.parse({ id, profileId: 'p', kind: 'text', title: id, content, policy: defaultUsePolicy(), revision: 1, createdAt: 1, updatedAt: 1, ...overrides });
const capture = (b = newIntake('p'), v = source()) => transitionIntake(b, { type: 'capture', operationId: v.id, sources: [v] }, 2);

test('one rough input is useful without individual model confirmation and can finish', () => {
  let b = capture(newIntake('p'), source('s', 'shopify dev 3yrs. price maybe 2k?'));
  b = transitionIntake(b, { type: 'finish' });
  assert.match(selectIntakeContext(b).text, /price maybe 2k\?/);
  const w = reconcileIntakeMemory(emptyWorkflow(), b);
  assert.equal(w.intelligence.facts[0].status, 'source-backed');
  assert.equal(w.intelligence.facts[0].profileId, 'p');
  assert.equal(b.session.finished, true);
});
test('three prompts include confirmation, survive serialization and cannot silently reopen', () => {
  let b = newIntake('p');
  for (const [key, prompt] of [['background', 'What is your background?'], ['pricing', 'Confirm this price'], ['timeline', 'Which deadline applies?']]) {
    b = transitionIntake(IntakeBundle.parse(JSON.parse(JSON.stringify(b))), { type: 'claim', key, prompt });
    b = transitionIntake(b, { type: 'respond', key: b.session.activeQuestion!, disposition: 'unknown', answer: '' });
  }
  b = transitionIntake(b, { type: 'claim', key: 'fourth', prompt: 'One more confirmation?' });
  assert.equal(b.session.asked.length, 3); assert.equal(b.session.activeQuestion, null); assert.equal(b.session.finished, true);
});
test('paraphrasing salary and price cannot defeat a declined topic', () => {
  let b = transitionIntake(newIntake('p'), { type: 'claim', key: questionKey('Salary expectations'), prompt: 'Salary expectations?' });
  b = transitionIntake(b, { type: 'respond', key: 'salary', disposition: 'later', answer: '' });
  b = transitionIntake(b, { type: 'improve', sessionId: 'another' });
  b = transitionIntake(b, { type: 'claim', key: questionKey('Desired compensation'), prompt: 'Desired compensation?' });
  assert.equal(b.session.activeQuestion, null); assert.equal(b.session.asked.length, 0);
});
test('a claimed prompt cannot be replaced by another tab and reloading consumes no slot', () => {
  let b = transitionIntake(newIntake('p'), { type: 'claim', key: 'first', prompt: 'First?' });
  b = transitionIntake(b, { type: 'claim', key: 'second', prompt: 'Second?' });
  b = transitionIntake(b, { type: 'claim', key: 'first', prompt: 'First?' });
  assert.deepEqual(b.session.asked, ['first']); assert.equal(b.session.activeQuestion, 'first');
});
test('answers and their original source commit in one state transition', () => {
  let b = transitionIntake(newIntake('p'), { type: 'claim', key: 'experience', prompt: 'What have you done?' });
  b = transitionIntake(b, { type: 'respond', key: b.session.activeQuestion!, disposition: 'answered', answer: 'I have not led a team.' });
  assert.equal(b.sources.length, 1); assert.equal(b.sources[0].content, 'I have not led a team.');
  assert.equal(b.session.activeQuestion, null);
});
test('local-only raw sources never enter processing, memory or context', () => {
  const b = capture(newIntake('p'), source('private', 'LOCAL_SECRET', { policy: { processing: 'local-only', context: true, learning: true } }));
  assert.equal(eligibleSources(b).length, 0); assert.equal(selectIntakeContext(b).text, '');
  const w = reconcileIntakeMemory(emptyWorkflow(), b); assert.equal(w.intelligence.facts.length, 0);
  assert.equal(professionalContext(w, '', 'p'), '');
});
test('capture retry is idempotent, draft saves reject another window revision', () => {
  const first = capture(); assert.deepEqual(capture(first), first);
  const draft = transitionIntake(first, { type: 'draft', text: 'unfinished', expectedRevision: first.session.draftRevision });
  assert.throws(() => transitionIntake(draft, { type: 'draft', text: 'stale', expectedRevision: first.session.draftRevision }), /another window/);
});
test('source edits preserve history and reject stale edits and organization results', () => {
  let b = capture(newIntake('p'), source('rate', 'My rate is $100/hour'));
  b = transitionIntake(b, { type: 'start-job', id: 'job', revision: b.session.revision }, 5);
  const revision = b.session.revision;
  b = transitionIntake(b, { type: 'edit-source', sourceId: 'rate', content: 'My rate is $200/hour', expectedRevision: 1 }, 6);
  assert.equal(b.sources[0].history[0].content, 'My rate is $100/hour');
  assert.throws(() => transitionIntake(b, { type: 'edit-source', sourceId: 'rate', content: 'stale', expectedRevision: 1 }), /changed/);
  assert.throws(() => transitionIntake(b, { type: 'end-job', id: 'job', revision, state: 'applied', error: '', result: { brain: 'stale $100', gaps: [], conflicts: [] } }), /old result/);
  assert.match(selectIntakeContext(b).text, /\$200/); assert.doesNotMatch(selectIntakeContext(b).text, /\$100/);
});
test('material recent input is included when old sources exhaust the context budget', () => {
  let b = capture(newIntake('p'), source('old', 'x'.repeat(59_900)));
  b = capture(b, source('current', 'Current approved rate is $200/hour', { updatedAt: 20 }));
  const c = selectIntakeContext(b);
  assert.match(c.text, /\$200/); assert(c.omitted.some(v => v.id === 'old'));
  assert.match(brainForUse('x'.repeat(60_000), [{ kind: 'text', title: 'Correction', content: '$200/hour' }], 60_000), /\$200/);
});
test('forget suppresses derivations and export/import while source removal preserves separate evidence', () => {
  let b = capture(); b = capture(b, source('independent', 'A separate fact'));
  b = transitionIntake(b, { type: 'forget', key: 'source:s', sourceIds: ['s'] });
  assert.doesNotMatch(selectIntakeContext(b).text, /Shopify/); assert.match(selectIntakeContext(b).text, /separate fact/);
  const restored = stageIntake(capture(), b);
  assert.equal(eligibleSources(restored).some(v => v.id === 's'), false);
  const w = reconcileIntakeMemory(emptyWorkflow(), b); assert.equal(w.intelligence.facts.some(v => v.id === 'source:s'), false);
});
test('fresh old restore stays inactive; activation never lifts current suppression', () => {
  const old = capture(); let restored = stageIntake(old);
  assert.equal(selectIntakeContext(restored).text, ''); assert.equal(restored.session.job, null);
  restored = transitionIntake(restored, { type: 'forget', key: 'source:s', sourceIds: ['s'] });
  restored = transitionIntake(restored, { type: 'activate' });
  assert.equal(selectIntakeContext(restored).text, '');
});
test('incoming restored sources do not disable existing permitted local input', () => {
  const existing = capture(newIntake('p'), source('current', 'Current local content'));
  const restored = stageIntake(capture(), existing);
  assert.equal(restored.session.quarantined, false);
  assert.match(selectIntakeContext(restored).text, /Current local content/); assert.doesNotMatch(selectIntakeContext(restored).text, /Shopify/);
});
test('candidate learning is bounded, deduplicated across summaries, and scoped', () => {
  const w = emptyWorkflow();
  for (let i = 0; i < 120; i++) learnCall(w, { callId: 'c' + i, profileId: 'p', counterpart: '', at: i, summary: { title: 'Call', summary: '', brainFacts: ['same fact', 'fact ' + i], myActions: [], othersActions: [], followUpEmail: '' } });
  assert(w.intelligence.facts.length <= 100);
  assert.equal(w.intelligence.facts.filter(v => v.value === 'same fact').length, 1);
  assert.equal(professionalContext(w, '', 'other'), '');
});
test('forgotten IDs are not silently dropped during a large merge', () => {
  let w = emptyWorkflow(); w.intelligence.forgotten = Array.from({ length: 5000 }, (_, i) => 'forgotten-' + i);
  w = reduceWorkflow(w, { type: 'forget-fact', id: 'new' });
  assert(w.intelligence.forgotten.includes('forgotten-0'));
  assert(mergeWorkflow(w, emptyWorkflow()).intelligence.forgotten.includes('forgotten-0'));
});
test('new backups retain policy/version state and reject cross-profile sources', () => {
  const b = capture(), profile = { id: 'p', name: 'Work', mode: 'job', brain: '', conflicts: [], gaps: [], organizedAt: null, createdAt: 1 };
  const backup = { app: 'clariprompt', version: 2, exportedAt: 1, capabilities: ['profile-intake-v1'], profiles: [profile], notes: [], calls: [], intake: [b] };
  assert.equal(parseBackup(backup).intake[0].sources[0].policy.processing, 'allowed');
  assert.throws(() => parseBackup({ ...backup, intake: [{ ...b, sources: [{ ...b.sources[0], profileId: 'another' }] }] }), /ownership/);
});

test('adding unrelated sources preserves an unfinished draft and rejects stale consumption', () => {
  let b = transitionIntake(newIntake('p'), { type: 'draft', text: 'Not finished yet', expectedRevision: 0 });
  b = capture(b, source('file'));
  assert.equal(b.session.draft, 'Not finished yet');
  assert.throws(() => transitionIntake(b, { type: 'capture', operationId: 'other', sources: [source('other')], clearDraftRevision: 0 }), /draft changed/);
  assert.equal(b.sources.length, 1);
});

test('unfinished answers survive reload, then commit with the selected privacy choice', () => {
  let b = transitionIntake(newIntake('p'), { type: 'claim', key: 'details', prompt: 'Anything useful?' });
  b = transitionIntake(b, { type: 'question-draft', key: 'details', sessionId: b.session.sessionId, text: 'Not for AI', expectedRevision: 0 });
  b = IntakeBundle.parse(JSON.parse(JSON.stringify(b)));
  assert.equal(b.session.questions[0].answer, 'Not for AI');
  b = transitionIntake(b, { type: 'respond', key: 'details', disposition: 'answered', answer: b.session.questions[0].answer, policy: { processing: 'local-only', context: true, learning: true } });
  assert.equal(selectIntakeContext(b).text, '');
});

test('forgetting blocks reimport under another ID and all derived-source descendants', () => {
  let b = capture(newIntake('p'), source('original', 'My rate is $200/hour'));
  b = capture(b, source('derived', 'Reviewed current rate: $200/hour', { parentIds: ['original'] }));
  b = transitionIntake(b, { type: 'forget', key: 'source:original', sourceIds: ['original'] });
  b = capture(b, source('reimport', 'My rate is $200/hour'));
  assert.equal(selectIntakeContext(b).text, '');
  b = transitionIntake(b, { type: 'activate' });
  assert.equal(selectIntakeContext(b).text, '', 'bulk recovery must not lift existing exclusions');
  b = transitionIntake(b, { type: 'reintroduce', sourceId: 'reimport' });
  assert.match(selectIntakeContext(b).text, /\$200/);
});

test('a newer withdrawal defeats an older explicit reintroduction after restore', () => {
  let b = capture();
  b = transitionIntake(b, { type: 'forget', key: 'source:s', sourceIds: ['s'] }, 10);
  b = transitionIntake(b, { type: 'reintroduce', sourceId: 's' }, 20);
  const old = structuredClone(b);
  b = transitionIntake(b, { type: 'forget', key: 'source:s', sourceIds: ['s'] }, 30);
  const restored = transitionIntake(stageIntake(old, b), { type: 'activate' }, 40);
  assert.equal(selectIntakeContext(restored).text, '');
});

test('account deletion history protects a restored profile whose local source history is gone', () => {
  const old = capture();
  const forgotten = transitionIntake(old, { type: 'forget', key: 'source:s', sourceIds: ['s'] }, 10);
  const w = reconcileIntakeMemory(emptyWorkflow(), forgotten);
  const restored = transitionIntake(stageIntake(old), { type: 'activate' }, 20);
  const next = reconcileIntakeMemory(w, restored);
  assert.equal(selectIntakeContext(restored).text, '');
  assert.equal(next.intelligence.facts.some(f => f.id === 'source:s'), false);
});

test('dense derived evidence is bounded and one restricted ancestor suppresses its descendants', () => {
  const b = newIntake('p');
  for (let i = 0; i < 70; i++) b.sources.push(source('s' + i, 'Evidence ' + i, i < 2 ? {} : { parentIds: ['s' + (i - 1), 's' + (i - 2)], parentRevisions: { ['s' + (i - 1)]: 1, ['s' + (i - 2)]: 1 } }));
  assert.equal(eligibleSources(b).length, 70);
  b.sources[0].policy.processing = 'local-only';
  assert.deepEqual(eligibleSources(b).map(s => s.id), ['s1']);
});

test('a long source is included by whole leading sections with an explicit omission, never through the memory index', () => {
  const b = capture(newIntake('p'), source('long', 'PRIVATE_PREFIX '.repeat(5000)));
  const w = reconcileIntakeMemory(emptyWorkflow(), b);
  const selected = selectIntakeContext(b);
  assert.equal(selected.included.length, 1);
  assert.match(selected.text, /part 1 of/);
  assert.ok(selected.text.length <= 60_000);
  assert.deepEqual(selected.omitted.map(v => v.reason), ['Partly included: the rest does not fit this request.']);
  assert.doesNotMatch(professionalContext(w, '', 'p'), /PRIVATE_PREFIX/);
  assert.equal(b.sources[0].content, 'PRIVATE_PREFIX '.repeat(5000));
});

test('correcting original evidence excludes stale accepted summaries and their descendants', () => {
  let b = capture(newIntake('p'), source('rate', 'My hourly rate is $100'));
  b = capture(b, source('summary', 'Reviewed hourly rate: $100', { parentIds: ['rate'] }));
  b = capture(b, source('derived', 'Proposal assumes $100 hourly', { parentIds: ['summary'] }));
  let w = reconcileIntakeMemory(emptyWorkflow(), b);
  b = transitionIntake(b, { type: 'edit-source', sourceId: 'rate', content: 'My hourly rate is $200', expectedRevision: 1 });
  w = reconcileIntakeMemory(w, b);
  assert.match(selectIntakeContext(b).text, /\$200/);
  assert.doesNotMatch(selectIntakeContext(b).text + professionalContext(w, '', 'p'), /\$100/);
  assert.equal(b.sources.find(v => v.id === 'summary')!.content, 'Reviewed hourly rate: $100', 'retain original for inspection');
});

test('review drafts survive source changes and reorganization without accepting stale material silently', () => {
  let b = capture();
  b = transitionIntake(b, { type: 'start-job', id: 'j', revision: b.session.revision });
  b = transitionIntake(b, { type: 'end-job', id: 'j', revision: b.session.revision, state: 'applied', error: '', result: { brain: 'Original AI draft', gaps: [], conflicts: [] } });
  b = transitionIntake(b, { type: 'review-draft', text: 'My carefully edited review', expectedRevision: b.session.reviewRevision });
  const oldReviewRevision = b.session.reviewRevision;
  b = capture(b, source('extra', 'Additional source'));
  assert.equal(b.session.reviewDraft, 'My carefully edited review');
  assert.throws(() => transitionIntake(b, { type: 'review-draft', text: 'stale tab', expectedRevision: oldReviewRevision - 1 }), /changed/);
  assert.throws(() => transitionIntake(b, { type: 'save-review', operationId: 'review-save', expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy: defaultUsePolicy(), acknowledgeChanges: false }), /Sources changed/);
  b = transitionIntake(b, { type: 'start-job', id: 'j2', revision: b.session.revision });
  b = transitionIntake(b, { type: 'end-job', id: 'j2', revision: b.session.revision, state: 'applied', error: '', result: { brain: 'New AI draft', gaps: [], conflicts: [] } });
  assert.equal(b.session.reviewDraft, 'My carefully edited review');
  b = transitionIntake(b, { type: 'save-review', operationId: 'review-save', expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy: defaultUsePolicy(), acknowledgeChanges: true });
  assert.match(selectIntakeContext(b).text, /carefully edited review/);
  assert.equal(b.session.reviewDraft, null);
});

test('long reviewed text becomes usable lossless sections with visible budget omissions', () => {
  let b = capture(); const text = Array.from({ length: 7000 }, (_, i) => `Reviewed statement ${i}.\n`).join('');
  b.session.organized = text.slice(0, 120_000); b.session.reviewSourceRevision = b.session.revision;
  b = transitionIntake(b, { type: 'save-review', operationId: 'sections', expectedRevision: b.session.revision, expectedReviewRevision: 0, policy: defaultUsePolicy(), acknowledgeChanges: false });
  const sections = b.sources.filter(s => s.id.startsWith('sections:'));
  assert.equal(sections.map(s => s.content).join(''), text.slice(0, 120_000));
  assert(selectIntakeContext(b).included.some(s => s.id.startsWith('sections:')));
  assert(selectIntakeContext(b).omitted.some(s => s.reason.startsWith('Does not fit')));
});

test('optional answer reopening spends a slot and supersedes the earlier saved answer', () => {
  let b = transitionIntake(newIntake('p'), { type: 'claim', key: 'pricing', prompt: 'Rate?' });
  b = transitionIntake(b, { type: 'respond', key: 'pricing', disposition: 'answered', answer: '$100/hour' });
  b = transitionIntake(b, { type: 'finish' });
  b = transitionIntake(b, { type: 'improve', sessionId: 'update' });
  b = transitionIntake(b, { type: 'reopen-question', key: 'pricing' });
  assert.equal(b.session.asked.length, 1);
  b = transitionIntake(b, { type: 'respond', key: 'pricing', disposition: 'answered', answer: '$200/hour' });
  assert.match(selectIntakeContext(b).text, /\$200/); assert.doesNotMatch(selectIntakeContext(b).text, /\$100/);
});

test('explicit re-add after removal is usable; re-adding forgotten content still needs deliberate reintroduction', () => {
  let b = capture(newIntake('p'), source('first', 'Reusable CV', { origin: 'library', referenceId: 'library:cv' }));
  b = transitionIntake(b, { type: 'remove-source', sourceId: 'first' });
  b = capture(b, source('second', 'Reusable CV', { origin: 'library', referenceId: 'library:cv' }));
  assert.equal(b.sources.length, 1); assert.match(selectIntakeContext(b).text, /Reusable CV/);
  b = transitionIntake(b, { type: 'forget', key: 'source:second', sourceIds: ['second'] });
  b = capture(b, source('third', 'Reusable CV', { origin: 'library', referenceId: 'library:cv' }));
  assert.equal(b.sources.find(v => v.id === 'third')?.restored, true); assert.equal(selectIntakeContext(b).text, '');
  b = transitionIntake(b, { type: 'reintroduce', sourceId: 'third' });
  assert.match(selectIntakeContext(b).text, /Reusable CV/);
});

test('selective restore leaves unselected sources inactive and profile deletion preserves exclusions', () => {
  let b = capture(); b = capture(b, source('other', 'Other background'));
  b = transitionIntake(stageIntake(b), { type: 'activate', sourceIds: ['other'] });
  assert.match(selectIntakeContext(b).text, /Other background/); assert.doesNotMatch(selectIntakeContext(b).text, /Shopify/);
  b = transitionIntake(b, { type: 'forget', key: 'source:other', sourceIds: ['other'] });
  const w = removeProfileMemory(reconcileIntakeMemory(emptyWorkflow(), b), 'p');
  assert.equal(w.intelligence.facts.length, 0); assert(w.intelligence.profileGuards.p.quarantined);
  assert(w.intelligence.intakeExclusions.p.length > 0);
});

test('review reapproval cannot detach previously private evidence from its summary', () => {
  let b = capture();
  b = transitionIntake(b, { type: 'start-job', id: 'private-review', revision: b.session.revision });
  b = transitionIntake(b, { type: 'end-job', id: 'private-review', revision: b.session.revision, state: 'applied', error: '', result: { brain: 'Summary of private evidence', gaps: [], conflicts: [] } });
  b = transitionIntake(b, { type: 'policy', sourceId: 's', policy: { processing: 'local-only', context: true, learning: true } });
  b = capture(b, source('unrelated', 'Permitted unrelated source'));
  assert.throws(() => transitionIntake(b, { type: 'save-review', operationId: 'unsafe', expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy: defaultUsePolicy(), acknowledgeChanges: true }), /private, removed/);
  assert.equal(b.session.organized, 'Summary of private evidence');
});

test('legacy derived sources without revision evidence are retained inactive for review', () => {
  let b = capture(); b.sources.push(source('old-summary', 'Old generated summary', { parentIds: ['s'] }));
  b = transitionIntake(b, { type: 'initialize' });
  assert.equal(b.sources.find(s => s.id === 'old-summary')!.outdated, true);
  assert.doesNotMatch(selectIntakeContext(b).text, /Old generated summary/);
});

test('draft processing choices survive reload without widening permission', () => {
  let b = transitionIntake(newIntake('p'), { type: 'draft', text: 'Not for external processing', expectedRevision: 0 });
  b = transitionIntake(b, { type: 'capture-policy', policy: { processing: 'local-only', context: true, learning: true } });
  b = IntakeBundle.parse(JSON.parse(JSON.stringify(b)));
  assert.equal(b.session.capturePolicy.processing, 'local-only');
  b = capture(b, source('private-draft', b.session.draft, { policy: b.session.capturePolicy }));
  assert.equal(selectIntakeContext(b).text, '');
});

test('a full memory index preserves sources and existing facts while allowing profile management', () => {
  const b = capture(), w = emptyWorkflow();
  w.intelligence.facts = Array.from({ length: 5000 }, (_, i) => ({ id: `kept-${i}`, kind: 'background' as const, label: 'Saved', value: 'Existing memory', status: 'confirmed' as const, contactId: null, profileId: null, callId: null, updatedAt: 1 }));
  const next = reconcileIntakeMemory(w, b);
  assert.equal(next.intelligence.facts.length, 5000); assert.equal(next.intelligence.facts[0].id, 'kept-0');
  assert.equal(b.session.memoryOmitted, 1); assert.match(selectIntakeContext(b).text, /Shopify/);
  next.intelligence.facts.pop();
  assert.equal(reconcileIntakeMemory(next, b).intelligence.facts.length, 5000);
  assert.equal(b.session.memoryOmitted, 0);
});

test('legacy migration rejects excess sources rather than silently clipping them', () => {
  const notes = Array.from({ length: 101 }, (_, i) => ({ id: i, kind: 'text' as const, title: 'Legacy note', content: `Original ${i}` }));
  assert.throws(() => legacyIntake({ id: 'p', brain: '', createdAt: 1 }, notes), /original data has not been changed/);
  assert.equal(notes.length, 101); assert.equal(notes[100].content, 'Original 100');
});

// ---------- 30 November audit regressions ----------

const organizeAndSave = (b: IntakeBundle, brain: string, op: string, reviewText?: string) => {
  b = transitionIntake(b, { type: 'start-job', id: 'job-' + op, revision: b.session.revision }, 10);
  b = transitionIntake(b, { type: 'end-job', id: 'job-' + op, revision: b.session.revision, state: 'applied', result: { brain, gaps: [], conflicts: [] } }, 11);
  if (reviewText !== undefined) b = transitionIntake(b, { type: 'review-draft', text: reviewText, expectedRevision: b.session.reviewRevision }, 12);
  return transitionIntake(b, { type: 'save-review', operationId: op, expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy: defaultUsePolicy() }, 13);
};

test('removing one source does not quarantine later documents, and activation keeps the current question', () => {
  let b = capture(newIntake('p'), source('a', 'Typed note'));
  b = transitionIntake(b, { type: 'remove-source', sourceId: 'a' });
  b = capture(b, source('doc', 'My CV: led checkout migration', { origin: 'document' }));
  assert.equal(b.sources.find(v => v.id === 'doc')?.restored, false);
  assert.match(selectIntakeContext(b).text, /checkout migration/);
  let q = transitionIntake(stageIntake(capture(newIntake('p'), source('x', 'Restored note'))), { type: 'activate', sourceIds: ['x'] });
  q = transitionIntake(q, { type: 'improve', sessionId: 'session-2' });
  q = transitionIntake(q, { type: 'claim', key: 'role', prompt: 'What is your role?' });
  q = transitionIntake(q, { type: 'activate' });
  assert.equal(q.session.activeQuestion, 'role'); assert.equal(q.session.finished, false);
});

test('only genuine withdrawals restrict earlier history; facts the user entered survive and history can be re-allowed', () => {
  let b = capture(newIntake('p'), source('n', 'Typo nite'));
  b = transitionIntake(b, { type: 'edit-source', sourceId: 'n', content: 'Typo note', expectedRevision: 1 });
  b = capture(b, source('extra', 'Extra'));
  b = transitionIntake(b, { type: 'remove-source', sourceId: 'extra' });
  b = capture(b, source('private', 'Private', { policy: { processing: 'local-only', context: true, learning: true } }));
  assert.equal(b.session.historyRestricted, false);
  b = transitionIntake(b, { type: 'forget', key: 'source:n', sourceIds: ['n'] }, 500);
  assert.equal(b.session.historyRestricted, true); assert.equal(b.session.historyCutoffAt, 500);
  let w = reconcileIntakeMemory(emptyWorkflow(), b);
  w.intelligence.facts.push(
    { id: 'typed', kind: 'preference', label: 'Tone', value: 'User prefers concise answers', status: 'confirmed', contactId: null, profileId: 'p', callId: null, updatedAt: 100 },
    { id: 'learned', kind: 'background', label: 'From call', value: 'Mentioned the withdrawn detail', status: 'confirmed', contactId: null, profileId: 'p', callId: 'c1', updatedAt: 100 },
  );
  const context = professionalContext(w, '', 'p');
  assert.match(context, /concise answers/); assert.doesNotMatch(context, /withdrawn detail/);
  b = transitionIntake(b, { type: 'allow-history' });
  w = reconcileIntakeMemory(w, b);
  assert.match(professionalContext(w, '', 'p'), /withdrawn detail/);
});

test('saving a review replaces earlier reviews, keeps primary lineage, and later removal cannot orphan it', () => {
  let b = capture(newIntake('p'), source('orig', 'Rate is $100/page'));
  b = organizeAndSave(b, 'Summary v1: $100/page', 'v1');
  b = organizeAndSave(b, 'Summary v2: $150/page', 'v2');
  const reviews = b.sources.filter(v => v.origin === 'review');
  assert.deepEqual(reviews.map(v => v.id), ['v2:0']);
  assert.deepEqual(reviews[0].parentIds, ['orig']);
  assert.doesNotMatch(selectIntakeContext(b).text, /Summary v1/);
});

test('a correction made while reviewing wins over the original wording it covers', () => {
  let b = capture(newIntake('p'), source('orig', 'GreenLeaf price: $100 per page'));
  b = organizeAndSave(b, 'Price: $100 per page', 'rv', 'Price: $200 per page (corrected)');
  const selected = selectIntakeContext(b);
  assert.match(selected.text, /\$200/); assert.doesNotMatch(selected.text, /\$100/);
  assert.match(selected.text, /reviewed by the user/);
  assert.deepEqual(selected.omitted.map(v => v.reason), ['Covered by your reviewed text']);
  b = capture(b, source('later', 'New note added after the review'));
  assert.match(selectIntakeContext(b).text, /added after the review/);
});

test('a migrated legacy profile near the old limit keeps its leading sections instead of disappearing', () => {
  const brain = ('# Profile\n' + 'Experienced developer. '.repeat(40) + '\n').repeat(70).slice(0, 59_950);
  const only = selectIntakeContext(legacyIntake({ id: 'p', brain, createdAt: 1 }, []));
  assert.equal(only.included.length, 1); assert.match(only.text, /Experienced developer/);
  let b = legacyIntake({ id: 'p', brain: brain.slice(0, 45_000), createdAt: 1 }, []);
  b = capture(b, source('new', 'N'.repeat(16_000), { createdAt: 5, updatedAt: 5 }));
  const mixed = selectIntakeContext(b);
  assert.deepEqual(mixed.included.map(v => v.id), ['new', 'legacy-brain:p']);
  assert.ok(mixed.text.length <= 60_000);
});

test('re-saving an unchanged earlier answer keeps it in context', () => {
  let b = transitionIntake(newIntake('p', 's'), { type: 'claim', key: 'pricing', prompt: 'What price is agreed?' });
  b = transitionIntake(b, { type: 'question-draft', key: 'pricing', sessionId: 's', text: '$500', expectedRevision: 0 });
  b = transitionIntake(b, { type: 'respond', key: 'pricing', disposition: 'answered', answer: '$500' });
  b = transitionIntake(b, { type: 'reopen-question', key: 'pricing' });
  b = transitionIntake(b, { type: 'respond', key: 'pricing', disposition: 'answered', answer: '$500' });
  assert.match(selectIntakeContext(b).text, /\$500/);
  assert.equal(b.sources.filter(v => v.policy.context).length, 1);
});

test('typing a heading inside one section never duplicates text', () => {
  let value = '## Rates\nHourly $80\n\n## Scope\nThree pages\n';
  const base = splitSections(value);
  for (const typed of ['Hourly $80\n## Discounts', 'Hourly $80\n## Discounts\n', 'Hourly $80\n## Discounts\nNone']) value = replaceSection(base, 0, typed);
  assert.equal((value.match(/## Discounts/g) ?? []).length, 1);
  assert.equal(value, '## Rates\nHourly $80\n## Discounts\nNone\n\n## Scope\nThree pages\n');
});

test('intake sources are not repeated in memory context and do not crowd out confirmed facts', () => {
  let b = newIntake('p');
  for (let i = 0; i < 3; i++) b = capture(b, source('n' + i, `Intake note ${i} `.padEnd(1400, 'y')));
  const w = reconcileIntakeMemory(emptyWorkflow(), b);
  for (let i = 0; i < 6; i++) w.intelligence.facts.push({ id: 'cf' + i, kind: 'preference', label: 'Confirmed ' + i, value: `Confirmed preference ${i}`, status: 'confirmed', contactId: null, profileId: 'p', callId: null, updatedAt: 10 + i });
  const context = professionalContext(w, '', 'p', 4500);
  assert.equal((context.match(/Confirmed preference/g) ?? []).length, 6);
  assert.doesNotMatch(context, /Intake note/);
});

test('question topics use whole words, keep entities apart and stay idempotent', () => {
  assert.notEqual(questionKey('How would you demonstrate impact?'), 'pricing');
  assert.notEqual(questionKey('Which corporate clients do you work with?'), 'pricing');
  assert.equal(questionKey('What is your hourly rate?'), 'pricing');
  assert.notEqual(questionKey('What is the GreenLeaf deadline?'), questionKey('What is the Acme deadline?'));
  assert.notEqual(questionKey('What languages do you speak?'), questionKey('What tools do you use daily?'));
  for (const prompt of ['What is the GreenLeaf deadline?', 'What tools do you use daily?', 'client', 'services']) assert.equal(questionKey(questionKey(prompt)), questionKey(prompt));
  assert.equal(questionKey('client'), 'role'); assert.equal(questionKey('cv'), 'background'); assert.equal(questionKey('services'), 'services');
});

test('restore over the source limit raises a capacity error the host can skip', () => {
  let current = newIntake('p'); for (let i = 0; i < 60; i++) current = capture(current, source('cur' + i, 'current ' + i));
  let incoming = newIntake('p'); for (let i = 0; i < 60; i++) incoming = capture(incoming, source('inc' + i, 'incoming ' + i));
  assert.throws(() => stageIntake(incoming, current), IntakeCapacityError);
  const known = stageIntake(current, current);
  assert.equal(known.session.historyRestricted, false);
});

test('imported exclusions keep their original time, so a later deliberate reintroduction stays valid', () => {
  let b = capture(newIntake('p'), source('cv', 'My CV'));
  const exclusion = { key: 'source:cv', sourceIds: ['cv'], fingerprints: [sourceFingerprint('My CV')], at: 100 };
  b = transitionIntake(b, { type: 'forget', key: 'source:cv', sourceIds: ['cv'] }, 100);
  b = transitionIntake(b, { type: 'reintroduce', sourceId: 'cv' }, 200);
  b = transitionIntake(b, { type: 'import-exclusions', exclusions: [exclusion] }, 300);
  assert.match(selectIntakeContext(b).text, /My CV/);
});

test('reviewed text inherits a parent learning opt-out', () => {
  let b = capture(newIntake('p'), source('quiet', 'Do not learn from this', { policy: { processing: 'allowed', context: true, learning: false } }));
  b = organizeAndSave(b, 'Summary of the quiet note', 'rv');
  assert.equal(b.sources.find(v => v.origin === 'review')?.policy.learning, false);
  assert.equal(reconcileIntakeMemory(emptyWorkflow(), b).intelligence.facts.length, 0);
});

test('a connected source awaiting review is not blocked everywhere; a forgotten one is, and removal prunes stale records', () => {
  let b = stageIntake(capture(newIntake('p'), source('w', 'Work thread', { origin: 'connected', referenceId: 'ws-1' })));
  let w = reconcileIntakeMemory(emptyWorkflow(), b);
  assert.equal(w.intelligence.sourceRestrictions.w.blocked, false);
  b = transitionIntake(b, { type: 'activate' });
  b = transitionIntake(b, { type: 'forget', key: 'source:w', sourceIds: ['w'] });
  w = reconcileIntakeMemory(w, b);
  assert.equal(w.intelligence.sourceRestrictions.w.blocked, true);
  let c = capture(newIntake('q'), source('v', 'Other thread', { profileId: 'q', origin: 'connected', referenceId: 'ws-2' }));
  w = reconcileIntakeMemory(w, c);
  c = transitionIntake(c, { type: 'remove-source', sourceId: 'v' });
  w = reconcileIntakeMemory(w, c);
  assert.equal(w.intelligence.sourceRestrictions.v, undefined);
  assert.equal(w.intelligence.sourceRestrictions.w.blocked, true);
});

test('fingerprints keep punctuation in numbers, while older punctuation-blind exclusions still apply', () => {
  assert.notEqual(sourceFingerprint('Price: 10.00'), sourceFingerprint('Price: 1,000'));
  assert.equal(sourceFingerprint('Price:  10.00 '), sourceFingerprint('price: 10.00'));
  let b = newIntake('p');
  b.session.exclusions.push({ key: 'old', sourceIds: [], fingerprints: ['v1:13:dd9e2d55:6d3cde3d'], at: 1 });
  const legacy = (text: string) => { let a = 2166136261, h = 5381; const n = text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); for (let i = 0; i < n.length; i++) { a = Math.imul(a ^ n.charCodeAt(i), 16777619); h = Math.imul(h, 33) ^ n.charCodeAt(i); } return `v1:${n.length}:${(a >>> 0).toString(16)}:${(h >>> 0).toString(16)}`; };
  b.session.exclusions[0].fingerprints = [legacy('Old private note')];
  b = capture(b, source('again', 'Old private note'));
  assert.equal(b.sources[0].restored, true);
  assert.equal(selectIntakeContext(b).text, '');
});

test('hosts rewrite only changed sources; versions can be cleared and are not copied', () => {
  let b = capture(newIntake('p'), source('a', 'First')); b = capture(b, source('b', 'Second'));
  const before = b.sources;
  b = transitionIntake(b, { type: 'edit-source', sourceId: 'a', content: 'First, edited', expectedRevision: 1 });
  assert.deepEqual(changedSources(before, b.sources).put.map(v => v.id), ['a']);
  assert.equal(cloneIntake(b, 'copy').sources.every(v => v.history.length === 0), true);
  b = transitionIntake(b, { type: 'clear-history', sourceId: 'a' });
  assert.equal(b.sources.find(v => v.id === 'a')?.history.length, 0);
});

test('derived text without pinned revisions is not used even when read without a transition', () => {
  const b = newIntake('p');
  b.sources.push(source('parent', 'Parent'), source('child', 'Old summary', { parentIds: ['parent'] }));
  assert.deepEqual(eligibleSources(b).map(v => v.id), ['parent']);
});

test('an over-long organized result is flagged rather than silently cut', () => {
  let b = capture(newIntake('p'), source('a', 'Note'));
  b = transitionIntake(b, { type: 'start-job', id: 'j', revision: b.session.revision });
  b = transitionIntake(b, { type: 'end-job', id: 'j', revision: b.session.revision, state: 'applied', result: { brain: 'Kept part', gaps: [], conflicts: [], truncated: true } });
  assert.equal(b.session.organizedTruncated, true);
});