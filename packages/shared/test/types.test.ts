import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasMultipleVoices, isTier, TIERS, whoLabel } from '@clariprompt/shared/types';

test('only Fast and Pro are tiers', () => {
  assert.deepEqual(Object.keys(TIERS), ['fast', 'pro']);
  assert.ok(isTier('fast') && isTier('pro'));
  assert.ok(!isTier('claude-haiku-5-5'));
});

test('tier labels never name a model provider', () => {
  for (const t of Object.values(TIERS)) {
    assert.doesNotMatch(`${t.label} ${t.hint}`, /claude|opus|haiku|sonnet|anthropic|gemini|gpt/i);
  }
});

test('whoLabel names interviewers only when several voices are present', () => {
  const lines = [
    { source: 'them' as const, speaker: 0 },
    { source: 'them' as const, speaker: 1 },
    { source: 'me' as const },
  ];
  assert.ok(hasMultipleVoices(lines));
  assert.equal(whoLabel(lines[1], true), 'Them 2');
  assert.equal(whoLabel(lines[1], true, true), 'Interviewer 2');
  assert.equal(whoLabel(lines[1], false), 'Them');
  assert.equal(whoLabel(lines[2], true), 'Me');
  assert.ok(!hasMultipleVoices([{ source: 'them', speaker: 0 }]));
});
