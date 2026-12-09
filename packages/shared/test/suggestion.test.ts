import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSuggestion } from '@clariprompt/shared/suggestion';

test('parses every section of a full answer', () => {
  const p = parseSuggestion(`SAY: I led the checkout migration to Go.
POINTS:
- p95 latency 900 ms → 180 ms
- Six months, two engineers
CUES: migration · Go · latency win
NEXT: Why Go? | What broke?
NOTE: Team size isn't in your notes.`);
  assert.equal(p.say, 'I led the checkout migration to Go.');
  assert.deepEqual(p.points, ['p95 latency 900 ms → 180 ms', 'Six months, two engineers']);
  assert.deepEqual(p.cues, ['migration', 'Go', 'latency win']);
  assert.deepEqual(p.next, ['Why Go?', 'What broke?']);
  assert.equal(p.note, "Team size isn't in your notes.");
});

test('handles partial streaming text', () => {
  const p = parseSuggestion('SAY: I led the');
  assert.equal(p.say, 'I led the');
  assert.deepEqual(p.points, []);
});

test('drops a preamble before SAY and the internal LOOKUP marker', () => {
  const p = parseSuggestion('Sure, here you go.\nSAY: Let me check that.\nLOOKUP: acme latest product launch');
  assert.equal(p.say, 'Let me check that.');
  assert.doesNotMatch(JSON.stringify(p), /LOOKUP|acme/);
});

test('falls back to point openings when CUES is missing', () => {
  const p = parseSuggestion('SAY: Yes.\nPOINTS:\n- Built the fraud scoring pipeline end to end');
  assert.deepEqual(p.cues, ['Built the fraud scoring']);
});

test('text without labels is treated as the answer', () => {
  assert.equal(parseSuggestion('Just say thanks.').say, 'Just say thanks.');
});
