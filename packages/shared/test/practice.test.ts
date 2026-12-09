import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPracticeKind, parseFeedback, parseQuestions } from '@clariprompt/shared/practice';

test('parseFeedback reads all sections', () => {
  const fb = parseFeedback(`SCORE: 7/10
GOOD:
- Clear structure
- Real numbers
IMPROVE:
- Mention the result
BETTER ANSWER: I cut p95 latency from 900 ms to 180 ms.`);
  assert.equal(fb.score, 7);
  assert.deepEqual(fb.good, ['Clear structure', 'Real numbers']);
  assert.deepEqual(fb.improve, ['Mention the result']);
  assert.equal(fb.better, 'I cut p95 latency from 900 ms to 180 ms.');
});

test('parseFeedback tolerates markdown bold and clamps the score', () => {
  const fb = parseFeedback('**SCORE:** 12\n**GOOD:**\n1. Confident\n**BETTER ANSWER:** Say more.');
  assert.equal(fb.score, 10);
  assert.deepEqual(fb.good, ['Confident']);
  assert.equal(fb.better, 'Say more.');
});

test('parseFeedback shows an unparseable reply as is', () => {
  const fb = parseFeedback('Sorry, something odd happened.');
  assert.equal(fb.score, null);
  assert.equal(fb.better, 'Sorry, something odd happened.');
});

test('parseQuestions drops numbering, chatter and duplicates, and stops at n', () => {
  const qs = parseQuestions(
    'Here are your questions:\n1. Tell me about yourself and your last role.\n2) Tell me about yourself and your last role.\n- How do you handle duplicate webhooks?\nQ3: Why are you leaving your current job?\n',
    2,
  );
  assert.deepEqual(qs, ['Tell me about yourself and your last role.', 'How do you handle duplicate webhooks?']);
});

test('isPracticeKind accepts only known kinds', () => {
  assert.ok(isPracticeKind('coding'));
  assert.ok(!isPracticeKind('trivia'));
});
