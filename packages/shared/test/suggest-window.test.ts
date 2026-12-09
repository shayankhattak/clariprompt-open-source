import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS, suggestWindow } from '../src/api';

const lines = (n: number) => Array.from({ length: n }, (_, i) => i);

test('short transcripts are sent whole', () => {
  assert.deepEqual(suggestWindow(lines(0)), []);
  assert.deepEqual(suggestWindow(lines(40)), lines(40));
});

test('the window keeps its first line while it grows, then jumps ahead a whole step', () => {
  for (let n = 41; n <= 79; n++) assert.equal(suggestWindow(lines(n))[0], 0, `n=${n}`);
  assert.equal(suggestWindow(lines(80))[0], 40);
  assert.equal(suggestWindow(lines(119))[0], 40);
  assert.equal(suggestWindow(lines(120))[0], 80);
});

test('every window ends with the newest line, has at least 40 lines, and fits the request limit with a prepared question', () => {
  for (let n = 1; n <= 500; n++) {
    const w = suggestWindow(lines(n));
    assert.equal(w.at(-1), n - 1);
    assert.ok(w.length >= Math.min(n, LIMITS.suggestMinLines));
    assert.ok(w.length + 1 <= LIMITS.suggestLines, `n=${n}: ${w.length} lines`);
  }
});

test('consecutive answers share their opening lines, so the server can read them from the cache', () => {
  let changes = 0;
  for (let n = 41; n <= 400; n++) if (suggestWindow(lines(n))[0] !== suggestWindow(lines(n - 1))[0]) changes++;
  assert.equal(changes, 9); // once every 40 lines, not on every line
});
