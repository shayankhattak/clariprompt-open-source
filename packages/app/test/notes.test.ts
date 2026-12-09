import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { configureService } from '../src/engine/http';
import { NotesTaker, type NotedLine } from '../src/engine/notes';

/** A scripted /v1/notes that records what it was sent. */
const bodies: { fresh: { text: string }[]; earlier: { text: string }[] }[] = [];
let delayMs = 0;
let server: Server;

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      bodies.push(JSON.parse(raw || '{}'));
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ notes: { summary: `round ${bodies.length}`, keyPoints: [], myActions: [], othersActions: [], openQuestions: [] } }));
      }, delayMs);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  configureService({
    apiBase: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    version: '0.1.0',
    authHeaders: () => ({ authorization: 'Bearer test' }),
    onUnauthorized: () => {},
    socketProtocols: () => undefined,
  });
});
after(() => new Promise<void>((r) => server.close(() => r())));

const line = (id: string, at: number, text: string): NotedLine => ({ id, at, text, source: 'them' });

function taker(lines: NotedLine[]) {
  return new NotesTaker({ mode: 'job', context: '', sessionRef: 'call', getTranscript: () => [...lines].sort((a, b) => a.at - b.at), emit: () => {} });
}

test('a sentence that finishes late (sorted before lines already in the notes) still reaches them', async () => {
  bodies.length = 0;
  const lines = [line('them-1', 10, 'We ship on Friday.'), line('them-2', 20, 'QA starts Monday.'), line('them-3', 30, 'Sara owns the release.'), line('them-5', 32, 'Docs by Thursday.')];
  const notes = taker(lines);
  assert.equal(await notes.update(), false, 'fewer than 5 new lines: wait for more (each update rewrites all the notes)');
  assert.equal(bodies.length, 0);
  lines.push(line('them-6', 34, 'Demo on Monday.'));
  assert.equal(await notes.update(), true);
  assert.deepEqual(bodies[0].fresh.map((l) => l.text), ['We ship on Friday.', 'QA starts Monday.', 'Sara owns the release.', 'Docs by Thursday.', 'Demo on Monday.']);

  // A long sentence of mine that started at 5 s finishes now, plus a new line.
  lines.push({ id: 'me-1', at: 5, text: 'I can cover the release notes.', source: 'me' }, line('them-4', 40, 'Great, thanks.'));
  assert.equal(await notes.update(true), true);
  assert.deepEqual(bodies[1].fresh.map((l) => l.text), ['I can cover the release notes.', 'Great, thanks.']);
  assert.ok(bodies[1].fresh.every((l) => !('id' in l)), 'ids stay on this device');
  assert.equal(await notes.update(true), false, 'nothing new');
});

test('a forced update at the end of the call waits for one in progress, then sends what is left', async () => {
  bodies.length = 0;
  delayMs = 150;
  try {
    const lines = [line('a', 1, 'One.'), line('b', 2, 'Two.'), line('c', 3, 'Three.'), line('c2', 3.1, 'Three and a bit.'), line('c3', 3.2, 'Nearly four.')];
    const notes = taker(lines);
    const running = notes.update();
    await new Promise((r) => setTimeout(r, 20));
    lines.push(line('d', 4, 'Four, said at the very end.'));
    assert.equal(await notes.update(), false, 'a regular tick skips while one is running');
    assert.equal(await notes.update(true), true);
    assert.equal(await running, true);
    assert.deepEqual(bodies.map((b) => b.fresh.map((l) => l.text)), [['One.', 'Two.', 'Three.', 'Three and a bit.', 'Nearly four.'], ['Four, said at the very end.']]);
    assert.equal(notes.current()?.summary, 'round 2');
  } finally {
    delayMs = 0;
  }
});
