import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brainForUse, RECENT_NOTES_HEADING } from '@clariprompt/shared/profile-brain';

const note = (title: string, content: string, kind: 'text' | 'pdf' = 'text') => ({ kind, title, content });

test('an organized profile with no new notes is used as is', () => {
  assert.equal(brainForUse('## Role\nPM at Acme', [], 1000), '## Role\nPM at Acme');
});

test('a never-organized profile uses its text notes', () => {
  const out = brainForUse('', [note('CV', 'PM at Acme for 4 years')], 1000);
  assert.equal(out, '### CV\n\nPM at Acme for 4 years');
});

test('notes added after organizing are appended under their own heading', () => {
  const out = brainForUse('## Role\nPM', [note('Pricing', 'Basic $1,500')], 1000);
  assert.ok(out.startsWith('## Role\nPM'));
  assert.ok(out.includes(RECENT_NOTES_HEADING));
  assert.ok(out.endsWith('### Pricing\n\nBasic $1,500'));
});

test('PDF and blank notes are skipped; they only count once organized', () => {
  assert.equal(brainForUse('', [note('cv.pdf', 'JVBERi0x', 'pdf'), note('Empty', '   ')], 1000), '');
});

test('the result never exceeds the limit', () => {
  assert.equal(brainForUse('', [note('Long', 'x'.repeat(500))], 100).length, 100);
});
