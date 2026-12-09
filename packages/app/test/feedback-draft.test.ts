import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localFeedbackDraft } from '../src/feedback-draft';
import { currentDraft, FeedbackScreenshot } from '@clariprompt/shared/feedback';

test('public drafts expire, retain retry references and exclude images/diagnostics', async () => {
  const values = new Map<string, string>();
  const store = localFeedbackDraft({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); } });
  const draft = { version: 1 as const, category: 'general' as const, message: 'A helpful suggestion.', expected: '', email: '', savedAt: Date.now(), lastRequest: { id: '54d995c5-197b-4354-84ce-125014ed2c86', fingerprint: 'a'.repeat(64) } };
  await store.set(draft); assert.deepEqual(await store.get(), draft);
  assert.equal(currentDraft({ ...draft, savedAt: Date.now() - 8 * 86400000 }), null);
  assert.equal(currentDraft({ ...draft, savedAt: Date.now() + 3600000 }), null);
  await assert.rejects(store.set({ ...draft, diagnostics: { system: 'secret' } } as never));
  await store.set(null); assert.equal(values.size, 0);
  assert.equal(FeedbackScreenshot.safeParse({ mime: 'image/svg+xml', data: 'AAAA' }).success, false);
  assert.equal(FeedbackScreenshot.safeParse({ mime: 'image/jpeg', data: 'not-a-screenshot' }).success, false);
});
