import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IntakeSource, defaultUsePolicy, newIntake, transitionIntake, type IntakeBundle } from '@clariprompt/shared/intake';
import { boundedOrganized, currentReviewText, organizableSources } from '../src/engine/intake';

const source = (id: string, content: string) => IntakeSource.parse({ id, profileId: 'p', kind: 'text', title: id, content, policy: defaultUsePolicy(), revision: 1, createdAt: 1, updatedAt: 1 });
const capture = (b: IntakeBundle, v: IntakeSource) => transitionIntake(b, { type: 'capture', operationId: v.id, sources: [v] }, 2);

test('organize sends primary sources as notes and the accepted review as existing knowledge', () => {
  let b = capture(newIntake('p'), source('orig', 'Rate is $100/page'));
  b = transitionIntake(b, { type: 'start-job', id: 'j', revision: b.session.revision }, 3);
  b = transitionIntake(b, { type: 'end-job', id: 'j', revision: b.session.revision, state: 'applied', result: { brain: '## Rates\n$200/page (corrected)', gaps: [], conflicts: [] } }, 4);
  b = transitionIntake(b, { type: 'save-review', operationId: 'rv', expectedRevision: b.session.revision, expectedReviewRevision: b.session.reviewRevision, policy: defaultUsePolicy() }, 5);
  assert.deepEqual(organizableSources(b).map(v => v.id), ['orig']);
  assert.equal(currentReviewText(b), '## Rates\n$200/page (corrected)');
});

test('an over-long organized result keeps whole lines and reports the cut', () => {
  const long = Array.from({ length: 20_000 }, (_, i) => `Line ${i} of the organized profile`).join('\n');
  const bounded = boundedOrganized(long);
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.brain.length <= 120_000);
  assert.ok(long.startsWith(bounded.brain) && bounded.brain.endsWith('\n'));
  assert.deepEqual(boundedOrganized('short'), { brain: 'short', truncated: false });
});
