import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws';
import type { TranscriptUpdate } from '@clariprompt/shared/types';
import { SpeechStream } from '../src/engine/speech';

/** A scripted relay: each new connection is handed to the current `script`. */
type Script = (ws: ServerSocket, url: URL) => void;
let script: Script = () => {};
let wss: WebSocketServer;
let baseUrl: string;
const connections: URL[] = [];

before(async () => {
  wss = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: (p) => (p.has('token') ? 'token' : false) });
  await new Promise((r) => wss.once('listening', r));
  baseUrl = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '', 'http://x');
    connections.push(url);
    script(ws, url);
  });
});
after(() => new Promise<void>((r) => wss.close(() => r())));

/** Says "ready"; by default also finishes when the app sends CloseStream, as the real relay does. */
const ready = (ws: ServerSocket, finishOnClose = true) => {
  ws.send(JSON.stringify({ type: 'ClariPrompt', event: 'ready' }));
  if (finishOnClose) ws.on('message', (d, bin) => !bin && d.toString().includes('CloseStream') && ws.close(1000));
};
const final = (ws: ServerSocket, transcript: string) =>
  ws.send(JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript }] } }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function stream(over: Partial<ConstructorParameters<typeof SpeechStream>[3]> = {}) {
  const updates: TranscriptUpdate[] = [];
  const errors: string[] = [];
  const notices: string[] = [];
  const s = new SpeechStream('them', (u) => updates.push(u), (m) => errors.push(m), {
    protocols: () => ['token', 'tok'],
    version: '0.1.0',
    baseUrl,
    sessionRef: 'call-1',
    onNotice: (m) => notices.push(m),
    ...over,
  });
  const finals = () => updates.filter((u) => u.final && u.text).map((u) => u.text);
  return { s, updates, errors, notices, finals };
}

test('opens only on "ready" and turns results into utterances', async () => {
  connections.length = 0;
  script = (ws) => {
    setTimeout(() => ready(ws), 30);
    ws.on('message', (d, bin) => bin && final(ws, `heard ${(d as Buffer).length} bytes`));
  };
  const { s, finals } = stream();
  await s.open();
  assert.equal(connections[0].searchParams.get('session'), 'call-1');
  assert.equal(connections[0].searchParams.get('purpose'), 'call');
  s.send(new Uint8Array(3200));
  await sleep(50);
  assert.deepEqual(finals(), ['heard 3200 bytes']);
  await s.close();
});

/** 100 ms of 16 kHz mono Int16 PCM: a sine at `level`. */
function pcm(level: number): Uint8Array {
  const buf = new Uint8Array(3200);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < 1600; i++) view.setInt16(i * 2, Math.round(Math.sin((i / 16) * Math.PI) * level * 0x7fff), true);
  return buf;
}

test('end of turn: after the silence tail the stream sends Finalize, and its answer closes the utterance by itself', async () => {
  const sent: string[] = [];
  script = (ws) => {
    ready(ws);
    let interim = false;
    ws.on('message', (d, bin) => {
      if (bin) {
        // Words heard, but the provider never says speech_final or UtteranceEnd in this test.
        if (!interim) ws.send(JSON.stringify({ type: 'Results', is_final: false, channel: { alternatives: [{ transcript: 'when can you start' }] } }));
        interim = true;
        return;
      }
      const msg = JSON.parse(d.toString()) as { type: string };
      sent.push(msg.type);
      if (msg.type === 'Finalize') ws.send(JSON.stringify({ type: 'Results', is_final: true, from_finalize: true, channel: { alternatives: [{ transcript: 'when can you start' }] } }));
    });
  };
  const { s, finals } = stream({ skipSilence: true });
  await s.open();
  for (let i = 0; i < 10; i++) s.send(pcm(0.2)); // 1 s of speech
  for (let i = 0; i < 10; i++) s.send(pcm(0.001)); // 1.0 s of quiet: still inside the tail
  await sleep(50);
  assert.ok(!sent.includes('Finalize'), 'not yet: the tail is longer than the provider\'s utterance-end gap');
  s.send(pcm(0.001)); // 1.1 s: the tail ends
  await sleep(50);
  assert.deepEqual(sent.filter((t) => t === 'Finalize'), ['Finalize']);
  assert.deepEqual(finals(), ['when can you start'], 'the turn ended without speech_final or UtteranceEnd');
  await s.close();
});

test('a refusal before "ready" rejects with the relay\'s reason and does not retry', async () => {
  connections.length = 0;
  script = (ws) => ws.close(4002, "You're out of credits. Top up to keep transcribing.");
  const { s } = stream();
  await assert.rejects(s.open(), /out of credits/);
  await sleep(700);
  assert.equal(connections.length, 1);
});

test('a dropped connection reconnects by itself and delivers audio buffered meanwhile', async () => {
  connections.length = 0;
  const received: number[] = [];
  script = (ws) => {
    const n = connections.length;
    ready(ws);
    ws.on('message', (d, bin) => bin && received.push(n));
    if (n === 1) setTimeout(() => ws.terminate(), 50); // network drop on the first connection
  };
  const { s, errors } = stream();
  await s.open();
  await sleep(100); // dropped now
  s.send(new Uint8Array(3200)); // during the gap: buffered
  s.send(new Uint8Array(3200));
  await sleep(900); // first retry after 500 ms
  assert.equal(connections.length, 2);
  assert.deepEqual(received, [2, 2], 'both chunks arrive on the new connection');
  assert.deepEqual(errors, []);
  await s.close();
});

test('server restart (4010) reconnects; takeover is only asked for on the first connection', async () => {
  connections.length = 0;
  script = (ws) => {
    ready(ws);
    if (connections.length === 1) setTimeout(() => ws.close(4010, 'ClariPrompt is restarting. Reconnecting…'), 30);
  };
  const { s, errors } = stream({ takeover: true, accountId: 'original-account' });
  await s.open();
  await sleep(800);
  assert.equal(connections.length, 2);
  assert.equal(connections[0].searchParams.get('takeover'), '1');
  assert.equal(connections[1].searchParams.get('takeover'), null);
  assert.ok(connections.every(url=>url.searchParams.get('account')==='original-account'),'reconnect retains the original content account');
  assert.deepEqual(errors, []);
  await s.close();
});

test('stops that need the user are reported, not retried', async () => {
  connections.length = 0;
  script = (ws) => {
    ready(ws);
    setTimeout(() => ws.close(4003, 'Listening moved to another device.'), 30);
  };
  const { s, errors } = stream();
  await s.open();
  await sleep(700);
  assert.deepEqual(errors, ['Listening moved to another device.']);
  assert.equal(connections.length, 1);
});

test('desktop reconnect keeps the original bearer even if the stored session is replaced', async () => {
  connections.length = 0;
  let token = 'synthetic-A';
  const seen: string[] = [];
  const observe = (_ws: ServerSocket, req: { headers: { 'sec-websocket-protocol'?: string } }) => {
    seen.push(req.headers['sec-websocket-protocol'] ?? '');
  };
  wss.on('connection', observe);
  script = ws => {
    ready(ws);
    if (connections.length === 1) setTimeout(() => ws.close(4010, 'Restarting'), 30);
  };
  const { s } = stream({ protocols: () => ['token', token] });
  try {
    await s.open();
    token = 'synthetic-B';
    await sleep(800);
    assert.equal(seen.length, 2);
    assert.ok(seen.every(header => header.includes('synthetic-A') && !header.includes('synthetic-B')));
  } finally {
    await s.close();
    wss.off('connection', observe);
  }
});

test('low-credit notices are passed on', async () => {
  script = (ws) => {
    ready(ws);
    setTimeout(() => ws.send(JSON.stringify({ type: 'ClariPrompt', event: 'low_credits', minutesLeft: 3 })), 20);
  };
  const { s, notices } = stream();
  await s.open();
  await sleep(60);
  assert.deepEqual(notices, ['About 3 minutes of credits left.']);
  await s.close();
});

test('close() asks the relay to flush and finishes when it closes', async () => {
  const controls: string[] = [];
  script = (ws) => {
    ready(ws, false);
    ws.on('message', (d, bin) => {
      if (bin) return;
      controls.push(d.toString());
      if (d.toString().includes('CloseStream')) {
        final(ws, 'last words');
        setTimeout(() => ws.close(1000), 10);
      }
    });
  };
  const { s, finals } = stream();
  await s.open();
  const t0 = Date.now();
  await s.close();
  assert.ok(Date.now() - t0 < 1000, 'did not wait for the timeout');
  assert.ok(controls.some((c) => c.includes('CloseStream')));
  assert.deepEqual(finals(), ['last words']);
});

test('with skipSilence, silent audio is not sent; speech is, followed by a Finalize when it stops', async () => {
  const received: { bytes: number; controls: string[] } = { bytes: 0, controls: [] };
  script = (ws) => {
    ready(ws);
    ws.on('message', (d, bin) => {
      if (bin) received.bytes += (d as Buffer).length;
      else received.controls.push(JSON.parse(d.toString()).type);
    });
  };
  const { s } = stream({ skipSilence: true });
  await s.open();
  const loud = new Uint8Array(3200);
  const view = new DataView(loud.buffer);
  for (let i = 0; i < 1600; i++) view.setInt16(i * 2, i % 2 ? 6000 : -6000, true);
  for (let i = 0; i < 30; i++) s.send(new Uint8Array(3200)); // 3 s of silence
  await sleep(50);
  assert.equal(received.bytes, 0);
  for (let i = 0; i < 5; i++) s.send(loud); // 0.5 s of speech
  for (let i = 0; i < 20; i++) s.send(new Uint8Array(3200)); // then quiet past the hangover
  await sleep(80);
  assert.ok(received.bytes >= 5 * 3200, `speech was sent (${received.bytes} bytes)`);
  assert.ok(received.bytes < 50 * 3200, 'most of the silence was skipped');
  assert.ok(received.controls.includes('Finalize'));
  assert.ok(s.usage().skippedSeconds > 2.5);
  await s.close();
});

test('stopping while a reconnect waits for "ready" is quick and reports nothing', async () => {
  connections.length = 0;
  script = (ws) => {
    if (connections.length === 1) {
      ready(ws);
      setTimeout(() => ws.terminate(), 30);
    } // later connections never get ready
  };
  const statuses: string[] = [];
  const { s, errors } = stream({ onStatus: (st) => statuses.push(st) });
  await s.open();
  await sleep(700); // dropped, then the first retry is connected but not ready
  assert.equal(connections.length, 2);
  const t0 = Date.now();
  await s.close();
  assert.ok(Date.now() - t0 < 500, `stopped in ${Date.now() - t0} ms`);
  await sleep(50);
  assert.deepEqual(errors, []);
  assert.deepEqual(statuses, ['reconnecting']);
});

test('stopping between reconnect attempts returns at once', async () => {
  connections.length = 0;
  script = (ws) => {
    ready(ws);
    setTimeout(() => ws.terminate(), 30);
  };
  const { s, errors } = stream({ onStatus: () => undefined });
  await s.open();
  await sleep(100); // dropped; the first retry is 500 ms away
  const t0 = Date.now();
  await s.close();
  assert.ok(Date.now() - t0 < 200, `stopped in ${Date.now() - t0} ms`);
  await sleep(600);
  assert.equal(connections.length, 1, 'no retry after stopping');
  assert.deepEqual(errors, []);
});

test('a stop that needs the user goes to onStatus, and restart(takeover) starts again', async () => {
  connections.length = 0;
  script = (ws) => {
    ready(ws);
    if (connections.length === 1) setTimeout(() => ws.close(4003, 'Listening moved to another device.'), 30);
  };
  const statuses: [string, string | undefined][] = [];
  const { s, errors } = stream({ onStatus: (st, m) => statuses.push([st, m]) });
  await s.open();
  await sleep(100);
  assert.deepEqual(statuses, [['stopped', 'Listening moved to another device.']]);
  assert.deepEqual(errors, [], 'reported through onStatus only');
  assert.equal(s.isStopped, true);
  await s.restart(true);
  assert.equal(connections.length, 2);
  assert.equal(connections[1].searchParams.get('takeover'), '1');
  assert.deepEqual(statuses.at(-1), ['live', undefined]);
  assert.equal(s.isStopped, false);
  await s.close();
});

test('words still being recognised when the connection drops are kept', async () => {
  connections.length = 0;
  script = (ws) => {
    ready(ws);
    if (connections.length === 1) {
      ws.send(JSON.stringify({ type: 'Results', is_final: true, channel: { alternatives: [{ transcript: 'I was saying' }] } }));
      ws.send(JSON.stringify({ type: 'Results', is_final: false, channel: { alternatives: [{ transcript: 'that the plan' }] } }));
      setTimeout(() => ws.terminate(), 30);
    }
  };
  const { s, finals } = stream({ onStatus: () => undefined });
  await s.open();
  await sleep(100);
  assert.deepEqual(finals(), ['I was saying that the plan']);
  await s.close();
});
