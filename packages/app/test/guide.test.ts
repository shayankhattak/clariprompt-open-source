import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUIDE } from '@clariprompt/shared/guide';
import { en } from '../src/i18n/en';

// The guided setup builds its text keys at runtime (guide.<mode>.<slot>.*), so the screen scan can't see them.
test('every guided step has a label, a question and an example in English', () => {
  const missing: string[] = [];
  for (const [mode, steps] of Object.entries(GUIDE)) {
    for (const s of steps) {
      for (const part of ['label', 'q', 'hint']) {
        const k = `guide.${mode}.${s.slot}.${part}`;
        if (!(k in en)) missing.push(k);
      }
    }
  }
  assert.deepEqual(missing, []);
});
