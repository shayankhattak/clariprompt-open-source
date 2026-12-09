import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Suggestion, TranscriptUpdate } from '@clariprompt/shared/types';
import { cleanError, isCreditError, mergeLine, mergeSuggestion } from '../src/liveState';

const upd = (id: string, text: string, final: boolean): TranscriptUpdate => ({ id, source: 'them', text, final, at: 1 });

test('mergeLine adds, updates, then retracts an utterance', () => {
  let lines = mergeLine([], upd('a', 'Hel', false));
  lines = mergeLine(lines, upd('a', 'Hello there', true));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Hello there');
  assert.equal(lines[0].final, true);
  lines = mergeLine(lines, upd('a', '', true)); // echo removed
  assert.equal(lines.length, 0);
});

test('mergeLine keeps only the newest lines when capped', () => {
  let lines = mergeLine([], upd('a', 'one', true), 2);
  lines = mergeLine(lines, upd('b', 'two', true), 2);
  lines = mergeLine(lines, upd('c', 'three', true), 2);
  assert.deepEqual(lines.map((l) => l.id), ['b', 'c']);
});

test('mergeSuggestion replaces by id and keeps the last six', () => {
  const s = (id: number, text = ''): Suggestion => ({ id, text, status: 'writing', searched: false, done: false, trigger: 'auto' });
  let list: Suggestion[] = [];
  for (let i = 1; i <= 8; i++) list = mergeSuggestion(list, s(i));
  assert.deepEqual(list.map((x) => x.id), [3, 4, 5, 6, 7, 8]);
  list = mergeSuggestion(list, s(8, 'SAY: done'));
  assert.equal(list.at(-1)?.text, 'SAY: done');
  assert.equal(list.length, 6);
});

test('cleanError strips the Electron IPC prefix', () => {
  const e = new Error("Error invoking remote method 'live:start': Error: Sign in to ClariPrompt first.");
  assert.equal(cleanError(e), 'Sign in to ClariPrompt first.');
});

test('cleanError also removes error class names such as ServiceError', () => {
  assert.equal(cleanError(new Error("Error invoking remote method 'account:request-code': ServiceError: Enter a valid email address.")), 'Enter a valid email address.');
  assert.equal(cleanError(new Error('ServiceError: You are out of credits.')), 'You are out of credits.');
  assert.equal(cleanError('Plain text stays: as it is'), 'Plain text stays: as it is');
});

test('isCreditError recognises an empty balance', () => {
  assert.ok(isCreditError("You're out of credits. Top up in Account, or wait for your monthly credits to reset."));
  assert.ok(!isCreditError('That code isn’t right.'));
});
