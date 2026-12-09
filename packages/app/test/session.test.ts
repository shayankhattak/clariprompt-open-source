import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws';
import type { EchoStatus, StreamHealth } from '@clariprompt/shared/types';
import { configureService } from '../src/engine/http';
import { LiveSession, type CallRecord } from '../src/engine/session';

/** A scripted speech relay for both sides of a call. */
type Script = (ws: ServerSocket, source: string) => void;
let script: Script = () => {};
let suggestRequests = 0;
let server: Server;
let wss: WebSocketServer;

before(async () => {
  server = createServer((req, res) => {
    req.resume();
    if (req.url !== '/v1/suggest') return void res.writeHead(204).end();
    suggestRequests++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ type: 'delta', text: 'SAY: The checkout migration.' })}\n\ndata: ${JSON.stringify({ type: 'done', firstTokenMs: 1 })}\n\n`);
  });
  wss = new WebSocketServer({ server, handleProtocols: (p) => (p.has('token') ? 'token' : false) });
  wss.on('connection', (ws, req) => script(ws, new URL(req.url ?? '', 'http://x').searchParams.get('source') ?? ''));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  configureService({
    apiBase: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    version: '0.1.0',
    authHeaders: () => ({ authorization: 'Bearer test' }),
    onUnauthorized: () => {},
    socketProtocols: () => ['token', 'tok'],
  });
});
after(async () => {
  for (const c of wss.clients) c.terminate();
  await new Promise<void>((r) => wss.close(() => r()));
  await new Promise<void>((r) => server.close(() => r()));
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ready = (ws: ServerSocket) => {
  ws.send(JSON.stringify({ type: 'ClariPrompt', event: 'ready' }));
  ws.on('message', (d, bin) => !bin && d.toString().includes('CloseStream') && ws.close(1000));
};

function session() {
  const health: StreamHealth[] = [];
  const errors: string[] = [];
  const saved: CallRecord[] = [];
  const s = new LiveSession(
    { onUpdate: () => {}, onSuggestion: () => {}, onNotes: () => {}, onError: (m) => errors.push(m), onNotice: () => {}, onStream: (h) => health.push(h) },
    { saveCall: (c) => void saved.push(c), writeTranscript: () => null, setSummary: () => {} },
  );
  return { s, health, errors, saved };
}

test('a side that runs out of credits is reported as stopped (not silently dead), and Reconnect brings it back', async () => {
  let refuse = true;
  script = (ws, source) => {
    ready(ws);
    if (source === 'them' && refuse) setTimeout(() => ws.close(4002, "You're out of credits."), 30);
  };
  const { s, health, errors } = session();
  await s.start();
  await sleep(100);
  assert.deepEqual(health, [{ source: 'them', state: 'stopped', message: "You're out of credits." }]);
  assert.deepEqual(s.streamHealth(), [{ source: 'them', state: 'stopped', message: "You're out of credits." }]);
  assert.deepEqual(s.snapshot().streams?.map((h) => h.state), ['stopped'], 'a window opening mid-call sees it too');
  assert.deepEqual(errors, []);

  refuse = false; // topped up
  await s.reconnect();
  assert.deepEqual(health.slice(-2).map((h) => h.state), ['reconnecting', 'live']);
  assert.deepEqual(s.streamHealth(), []);
  await s.stop();
});

test('a failed reconnect keeps the side stopped with the new reason', async () => {
  script = (ws, source) => {
    if (source === 'them') {
      ws.close(4003, 'Listening moved to another device.');
      return;
    }
    ready(ws);
  };
  const { s } = session();
  await assert.rejects(s.start(), /another device/);
  script = (ws, source) => {
    ready(ws);
    if (source === 'them') setTimeout(() => ws.close(4003, 'Listening moved to another device.'), 20);
  };
  const second = session();
  await second.s.start();
  await sleep(80);
  // The other device still holds the call: the relay refuses before "ready".
  script = (ws, source) => (source === 'them' ? ws.close(4003, 'Listening moved to another device.') : ready(ws));
  await assert.rejects(second.s.reconnect(), /another device/);
  assert.equal(second.s.streamHealth()[0]?.state, 'stopped');
  await second.s.stop();
});

test('the mic picking up the other side does not cancel their answer; the user really speaking does', async () => {
  const sockets: Record<string, ServerSocket> = {};
  script = (ws, source) => {
    sockets[source] = ws;
    ready(ws);
  };
  const result = (ws: ServerSocket, transcript: string, final: boolean) =>
    ws.send(JSON.stringify({ type: 'Results', is_final: final, speech_final: final, channel: { alternatives: [{ transcript }] } }));
  const profile = { id: 'p', name: 'Interviews', mode: 'interview' as const, brain: '', conflicts: [], gaps: [], organizedAt: null, createdAt: 0 };
  const s = new LiveSession(
    { onUpdate: () => {}, onSuggestion: () => {}, onNotes: () => {}, onError: () => {}, onNotice: () => {} },
    { saveCall: () => {}, writeTranscript: () => null, setSummary: () => {} },
    { tier: 'fast', profile, context: '', webSearch: false, answerStyle: 'simple', voiceProfile: '', liveNotes: false },
  );
  await s.start();
  await sleep(50);
  suggestRequests = 0;

  result(sockets.them, 'Can you tell me about a project you are proud of?', true);
  await sleep(60);
  result(sockets.me, 'tell me about a project you are proud', false); // the speakers, heard by the mic
  await sleep(500);
  assert.equal(suggestRequests, 1, 'the echo did not cancel the answer');

  result(sockets.them, 'How did you measure the result?', true);
  await sleep(60);
  result(sockets.me, 'Sure, we tracked conversion every week', false); // the user answering
  await sleep(500);
  assert.equal(suggestRequests, 1, 'no automatic answer while the user is already answering');
  await s.stop();
});

test('speakers: one echo is not enough, two switch the echo guard on; the banner buttons work', async () => {
  const sockets: Record<string, ServerSocket> = {};
  script = (ws, source) => {
    sockets[source] = ws;
    ready(ws);
  };
  const say = (ws: ServerSocket, transcript: string) =>
    ws.send(JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript }] } }));
  const echo: EchoStatus[] = [];
  const s = new LiveSession(
    { onUpdate: () => {}, onSuggestion: () => {}, onNotes: () => {}, onError: () => {}, onNotice: () => {}, onEcho: (e) => echo.push(e) },
    { saveCall: () => {}, writeTranscript: () => null, setSummary: () => {} },
  );
  await s.start();
  await sleep(50);

  say(sockets.them, 'Can you tell me about a project you are proud of?');
  await sleep(40);
  say(sockets.me, 'tell me about a project you are proud of'); // the speakers, heard by the mic
  await sleep(40);
  assert.deepEqual(echo, [], 'a single echo could be chance');

  say(sockets.them, 'And how did you measure the result of that project?');
  await sleep(40);
  say(sockets.me, 'how did you measure the result of that project');
  await sleep(40);
  assert.deepEqual(echo, [{ speakers: true, dismissed: false }]);

  s.echoAction('ignore');
  assert.deepEqual(echo.at(-1), { speakers: true, dismissed: true }, 'banner hidden, guard stays on');
  s.echoAction('headphones');
  assert.deepEqual(echo.at(-1), { speakers: false, dismissed: true }, 'guard off');
  await s.stop();
});

test('on speakers, a mic line that starts with their words keeps only the user reply, whichever arrives first', async () => {
  const sockets: Record<string, ServerSocket> = {};
  script = (ws, source) => {
    sockets[source] = ws;
    ready(ws);
  };
  const say = (ws: ServerSocket, transcript: string) =>
    ws.send(JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript }] } }));
  const shown = new Map<string, string>();
  const saved: CallRecord[] = [];
  const s = new LiveSession(
    { onUpdate: (u) => { if (u.source === 'me') shown.set(u.id, u.text); }, onSuggestion: () => {}, onNotes: () => {}, onError: () => {}, onNotice: () => {} },
    { saveCall: (c) => void saved.push(c), writeTranscript: () => null, setSummary: () => {} },
  );
  await s.start();
  await sleep(50);

  say(sockets.them, 'Do you have any customers currently in the market?');
  await sleep(40);
  say(sockets.me, 'Do you have any customers currently in the market? Right now we have only one customer.');
  await sleep(40);
  // The other order: the mic copy is final before their line is.
  say(sockets.me, 'What is your plan for next year? My plan is to get the first hundred customers.');
  await sleep(40);
  say(sockets.them, 'What is your plan for next year?');
  await sleep(40);
  // Short echo of how their line started, heard at the same moment.
  say(sockets.them, 'Oh okay, and are you looking at the Middle East only?');
  say(sockets.me, 'Oh okay.');
  await sleep(40);
  await s.stop();

  const mine = saved.at(-1)!.transcript.filter((l) => l.source === 'me').map((l) => l.text);
  assert.deepEqual(mine, ['Right now we have only one customer.', 'My plan is to get the first hundred customers.']);
  assert.deepEqual([...shown.values()].filter(Boolean), mine, 'the live transcript shows the same');
});

test('Stop preserves final words from the draining relay without starting another paid suggestion', async () => {
  script = (ws, source) => {
    ws.send(JSON.stringify({type:'ClariPrompt',event:'ready'}));
    ws.on('message', (data, binary) => {
      if (binary || !data.toString().includes('CloseStream')) return;
      if (source === 'them') ws.send(JSON.stringify({type:'Results',is_final:true,speech_final:true,channel:{alternatives:[{transcript:'What is your notice period?'}]}}));
      setTimeout(() => ws.close(1000), 20);
    });
  };
  const saved: CallRecord[] = [];
  const s = new LiveSession(
    {onUpdate:()=>{},onSuggestion:()=>{},onNotes:()=>{},onError:()=>{},onNotice:()=>{}},
    {saveCall:c=>void saved.push(c),writeTranscript:()=>null,setSummary:()=>{}},
    {tier:'fast',profile:{id:'p',name:'Fixture',mode:'job',brain:'',conflicts:[],gaps:[],organizedAt:null,createdAt:0},context:'',webSearch:false,answerStyle:'simple',voiceProfile:'',liveNotes:false},
  );
  await s.start();
  suggestRequests = 0;
  await s.stop();
  await sleep(500);
  assert.equal(saved.at(-1)?.transcript[0]?.text, 'What is your notice period?');
  assert.equal(suggestRequests, 0);
});

test('session-only listening never writes history, transcripts, summaries or learning and clears content at stop', async () => {
  script = (ws, source) => {
    ready(ws);
    if (source === 'them') setTimeout(() => ws.send(JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript: 'PRIVATE_SESSION_ONLY' }] } })), 20);
  };
  const calls: string[] = [];
  const s = new LiveSession(
    { onUpdate: () => {}, onSuggestion: () => {}, onNotes: () => {}, onError: () => {}, onNotice: () => {} },
    { saveCall: () => { calls.push('history'); }, writeTranscript: () => { calls.push('file'); return null; }, setSummary: () => { calls.push('summary'); } },
    undefined, { sessionOnly: true, context: 'EPHEMERAL_CONTEXT', liveNotes: true },
  );
  await s.start(); await sleep(80);
  assert.match(s.transcript().map(v => v.text).join(' '), /PRIVATE_SESSION_ONLY/);
  assert.equal(await s.stop(), null);
  assert.deepEqual(calls, []); assert.deepEqual(s.transcript(), []);
  assert.equal(s.snapshot().notes, null);
  await assert.rejects(s.summarize(), /Session-only/);
});
