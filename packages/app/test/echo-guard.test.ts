import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EchoGuard } from '../src/engine/echo-guard';

const CHUNK = 100;

/** Feeds `seconds` of audio: far-end level and mic level per 100 ms chunk. Returns each mic chunk's minLevel. */
function run(g: EchoGuard, seconds: number, far: number, mic: number | (() => number), start = 0) {
  const out: { minLevel: number; echoGone: boolean }[] = [];
  for (let i = 0; i < (seconds * 1000) / CHUNK; i++) {
    const now = start + i * CHUNK;
    g.farChunk(far, now);
    out.push(g.micChunk(typeof mic === 'number' ? mic : mic(), CHUNK, now));
  }
  return out;
}

test('off by default: headphone users get no extra requirement at all', () => {
  const g = new EchoGuard();
  assert.ok(run(g, 5, 0.1, 0.03).every((r) => r.minLevel === 0 && !r.echoGone));
});

test('on speakers it holds back the echo but lets a normal voice through while they talk', () => {
  const g = new EchoGuard();
  g.activate();
  // They talk (far 0.1); the mic hears them at 0.02 through the speakers.
  const learned = run(g, 3, 0.1, 0.02).at(-1)!;
  assert.ok(learned.minLevel > 0.02, `echo (0.02) stays below the requirement ${learned.minLevel}`);
  // The user talking over them is much louder at the mic than the echo.
  assert.ok(learned.minLevel < 0.08, 'a speaking voice (≥0.08) always gets through');
});

test('when they stop talking the requirement goes away after the echo tail', () => {
  const g = new EchoGuard();
  g.activate();
  run(g, 2, 0.1, 0.02);
  // 2 s later nobody on their side is talking.
  const quiet = run(g, 1, 0, 0.02, 2_500);
  assert.equal(quiet.at(-1)!.minLevel, 0);
});

test('the user talking over them for a while does not teach the guard that their voice is echo', () => {
  const g = new EchoGuard();
  g.activate();
  run(g, 2, 0.1, 0.02); // learn the echo
  const doubleTalk = run(g, 5, 0.1, 0.15, 2_000); // 5 s of the user talking over them
  assert.ok(doubleTalk.every((r) => r.minLevel < 0.15), 'the user stays above the requirement throughout');
});

test('headphones plugged in: a silent mic while they talk switches the guard off', () => {
  const g = new EchoGuard();
  g.activate();
  run(g, 2, 0.1, 0.02);
  const after = run(g, 16, 0.1, 0.001, 2_000);
  const at = after.findIndex((r) => r.echoGone);
  assert.ok(at >= 0, 'switched off');
  assert.ok(at * 100 <= 15_100, `within about 15 s of them talking (${at * 100} ms)`);
});

test('a mostly-silent mic with echo now and then does not count as headphones', () => {
  const g = new EchoGuard();
  g.activate();
  let i = 0;
  // Echo in 1 chunk out of 5 (e.g. only their loud syllables reach the mic): still speakers.
  assert.ok(run(g, 60, 0.1, () => (i++ % 5 === 0 ? 0.02 : 0.001)).every((r) => !r.echoGone));
});

test('still on speakers: no false "echo gone" while the echo keeps arriving', () => {
  const g = new EchoGuard();
  g.activate();
  assert.ok(run(g, 30, 0.1, 0.02).every((r) => !r.echoGone));
});
