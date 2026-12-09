import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAPTURE_CHUNK_MS, ENDPOINTING_MS, SILENCE_HANGOVER_MS, UTTERANCE_END_MS } from '@clariprompt/shared/speech';
import { rmsOf, SilenceGate } from '../src/engine/silence-gate';

/** 100 ms of 16 kHz mono Int16 PCM: a sine at `level` (0..1), or silence. */
function chunk(level: number): Uint8Array {
  const n = 1600;
  const buf = new Uint8Array(n * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < n; i++) view.setInt16(i * 2, Math.round(Math.sin((i / 16) * Math.PI) * level * 0x7fff), true);
  return buf;
}
const quiet = () => chunk(0.001);
const speech = () => chunk(0.2);

test('rmsOf reads Int16 little-endian PCM', () => {
  assert.equal(rmsOf(new Uint8Array(3200)), 0);
  assert.ok(Math.abs(rmsOf(chunk(0.5)) - 0.5 / Math.SQRT2) < 0.01);
});

test('silence is held back, speech is sent with its pre-roll, and the hangover lets the utterance close', () => {
  const g = new SilenceGate({ preRollMs: 300, hangoverMs: 500 });
  for (let i = 0; i < 20; i++) assert.deepEqual(g.push(quiet()).send, []); // 2 s of silence: nothing sent
  const first = g.push(speech());
  assert.equal(first.send.length, 4); // 300 ms pre-roll + the speech chunk
  assert.equal(g.speaking, true);
  for (let i = 0; i < 5; i++) assert.equal(g.push(speech()).send.length, 1);
  // Quiet after speech keeps flowing until the hangover ends, then the gate closes once.
  const after = Array.from({ length: 5 }, () => g.push(quiet()));
  assert.ok(after.every((r) => r.send.length === 1));
  assert.deepEqual(after.map((r) => r.closed), [false, false, false, false, true]);
  assert.equal(g.speaking, false);
  assert.deepEqual(g.push(quiet()).send, []);
  // 2 s skipped, minus the 300 ms pre-roll that was sent after all.
  assert.ok(Math.abs(g.skippedSeconds - 1.8) < 0.01, `skipped ${g.skippedSeconds}`);
  assert.ok(Math.abs(g.sentSeconds - 1.4) < 0.01, `sent ${g.sentSeconds}`);
});

test('the default tail outlasts the provider\'s utterance-end gap by a chunk, so UtteranceEnd still arrives', () => {
  assert.ok(SILENCE_HANGOVER_MS > UTTERANCE_END_MS, 'the provider must receive the whole gap');
  assert.ok(SILENCE_HANGOVER_MS - UTTERANCE_END_MS >= CAPTURE_CHUNK_MS, 'the gate hears the end of speech up to a chunk late');
  assert.ok(SILENCE_HANGOVER_MS > ENDPOINTING_MS);
  const g = new SilenceGate();
  g.push(speech());
  const closes = Array.from({ length: 20 }, () => g.push(quiet()).closed);
  // Closes (and Finalize is sent) after exactly SILENCE_HANGOVER_MS of quiet: 11 chunks of 100 ms.
  assert.equal(closes.indexOf(true), SILENCE_HANGOVER_MS / 100 - 1);
  assert.equal(closes.filter(Boolean).length, 1);
});

test('the echo requirement holds back sound below it without raising the noise floor, and lets speech through', () => {
  const g = new SilenceGate({ hangoverMs: 300 });
  const echo = () => chunk(0.03); // above the normal threshold: would open the gate without the guard
  for (let i = 0; i < 30; i++) assert.deepEqual(g.push(echo(), 0.06).send, [], 'echo held back');
  assert.ok(g.echoSkippedSeconds > 2.9, `counted as echo: ${g.echoSkippedSeconds}`);
  // Right after the echo, a quiet voice with no requirement still opens the gate: the floor did not rise.
  assert.ok(g.push(chunk(0.02)).send.length > 0);
  // And a voice louder than the requirement gets through while it applies.
  const g2 = new SilenceGate();
  assert.ok(g2.push(speech(), 0.06).send.length > 0);
});

test('a steady noise floor stops counting as speech over time, so the gate does not stay open all call', () => {
  const g = new SilenceGate({ hangoverMs: 300 });
  const hum = () => chunk(0.012); // above the minimum threshold, like a loud fan
  let lastSent = 0;
  for (let i = 0; i < 600; i++) if (g.push(hum()).send.length) lastSent = i; // 60 s
  assert.ok(lastSent < 599, 'the gate eventually closed on constant noise');
  // Real speech over the hum still opens it.
  assert.ok(g.push(speech()).send.length > 0);
});
