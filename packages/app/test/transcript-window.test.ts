import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRANSCRIPT_WINDOW, transcriptWindow, windowFor } from '../src/ui/transcript-window';

// A three-hour call at roughly one final line every two seconds.
const LONG_CALL = 5_400;

test('a long call renders a bounded window that follows the latest lines', () => {
  const { start, end } = transcriptWindow(LONG_CALL, null);
  assert.equal(end - start, TRANSCRIPT_WINDOW);
  assert.equal(end, LONG_CALL);
  assert.deepEqual(transcriptWindow(12, null), { start: 0, end: 12 });
  assert.deepEqual(transcriptWindow(0, null), { start: 0, end: 0 });
});

test('a fixed window keeps the reader in place while lines keep arriving', () => {
  const reading = transcriptWindow(LONG_CALL, 1_200);
  assert.deepEqual(transcriptWindow(LONG_CALL + 300, 1_200), reading);
  assert.deepEqual(transcriptWindow(50, 400), { start: 49, end: 50 });
});

test('every line stays reachable: jumping from notes opens the window that contains it', () => {
  for (const index of [0, 99, 100, 2_345, LONG_CALL - 1]) {
    const { start, end } = transcriptWindow(LONG_CALL, windowFor(index));
    assert.ok(index >= start && index < end, `line ${index} is in [${start}, ${end})`);
  }
});
