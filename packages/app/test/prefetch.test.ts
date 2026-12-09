import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentWords, matchPrepared, similarity } from '../src/engine/prefetch';

test('content words drop filler and common words', () => {
  assert.deepEqual([...contentWords('So, um, what is your notice period?')], ['notice', 'period']);
});

test('a rephrased predicted question matches; a different question does not', () => {
  const predicted = ['What is your notice period?', 'Why are you leaving your current job?'];
  assert.equal(matchPrepared("Okay, and what's your notice period at the moment?", predicted), 0);
  assert.equal(matchPrepared('So why are you leaving your current job?', predicted), 1);
  assert.equal(matchPrepared('So why are you thinking of leaving your current job?', predicted), -1, 'uncertain paraphrases get a fresh answer');
  assert.equal(matchPrepared('How do you handle duplicate webhooks?', predicted), -1);
  // One shared word is not enough on its own.
  assert.equal(matchPrepared('Tell me about your current team.', predicted), -1);
});

test('similarity is symmetric and zero for empty input', () => {
  assert.deepEqual(similarity('pricing for the pro plan', 'pro plan pricing'), similarity('pro plan pricing', 'pricing for the pro plan'));
  assert.deepEqual(similarity('', 'anything'), { score: 0, shared: 0 });
});

test('prepared answers reject negation, changed intent, numbers, roles and ambiguous predictions', () => {
  for (const [asked, predicted] of [
    ['Why should we not use Redis?', 'Why should we use Redis?'],
    ["Why shouldn't we use Redis?", 'Why should we use Redis?'],
    ['How do you cause duplicate payments?', 'How do you prevent duplicate payments?'],
    ['Why do you use Redis?', 'How do you use Redis?'],
    ['Can you deliver 5 projects?', 'Can you deliver 3 projects?'],
    ['Why did you replace them?', 'Why did they replace you?'],
    ['What happened before the deployment?', 'What happened after the deployment?'],
    ['Should we use Redis?', 'Can we use Redis?'],
  ]) assert.equal(matchPrepared(asked, [predicted]), -1, asked);
  assert.equal(matchPrepared('What is your notice period?', ['What is your notice period?', 'What is your notice period?']), -1);
});
