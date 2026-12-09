import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { Profile, Suggestion } from '@clariprompt/shared/types';
import { configureService } from '../src/engine/http';
import { asksForAnswer, isSmallTalk, Suggester, type TranscriptLine } from '../src/engine/suggester';

/** A scripted /v1/suggest: answers with text chosen from the request, and records every request body. */
const bodies: Record<string, unknown>[] = [];
let answer: (b: Record<string, unknown>) => string = () => 'SAY: Hello.';
let delayMs = 0; // how long the scripted answer takes to start
let server: Server;

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const b = JSON.parse(raw || '{}') as Record<string, unknown>;
      bodies.push(b);
      if (req.url !== '/v1/suggest') { res.writeHead(204).end(); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      setTimeout(() => {
        if (res.destroyed) return;
        res.write(`data: ${JSON.stringify({ type: 'delta', text: answer(b) })}\n\n`);
        res.end(`data: ${JSON.stringify({ type: 'done', firstTokenMs: 5 })}\n\n`);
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const profile: Profile = { id: 'p', name: 'Interviews', mode: 'interview', brain: '- Notice period: one month', conflicts: [], gaps: [], organizedAt: null, createdAt: 0 };

test('live requests refresh saved context and discard a reply if privacy changed during generation', async () => {
  bodies.length = 0; delayMs = 100;
  let revision = 'current', brain = 'CURRENT_RATE_200';
  const shown: Suggestion[] = [];
  const s = new Suggester({
    tier: 'fast', profile: { ...profile, brain: 'STALE_RATE_100' }, context: '', webSearch: false, answerStyle: 'simple', voiceProfile: '', sessionRef: 'call', prefetch: true,
    refreshContext: async () => ({ profile: { ...profile, brain }, memory: '', revision }),
    getTranscript: () => [{ source: 'them', text: 'What is your current rate?', at: 1 }], emit: value => shown.push(value),
  });
  s.suggestNow(); await sleep(45);
  assert.equal((bodies[0].profile as { brain: string }).brain, 'CURRENT_RATE_200');
  brain = ''; revision = 'private';
  await sleep(180);
  assert.equal(shown.at(-1)?.superseded, true); assert.equal(shown.at(-1)?.text, '');
  assert.equal(bodies.filter(v => v.trigger === 'prefetch').length, 0);
  s.stop(); delayMs = 0;
});

function make(prefetch: boolean, autoSuggest: 'turn' | 'questions' | 'off' = 'turn') {
  const lines: TranscriptLine[] = [{ source: 'them', text: 'Tell me about yourself please.', at: 1 }];
  const shown: Suggestion[] = [];
  const s = new Suggester({
    tier: 'fast', profile, context: '', webSearch: false, answerStyle: 'simple', voiceProfile: '', sessionRef: 'call',
    memory: '- Last call: promised a portfolio link.', prefetch, autoSuggest,
    getTranscript: () => lines, emit: (x) => shown.push(x),
  });
  return { s, lines, shown };
}

test('answers to predicted questions are prepared, and shown instantly when they are asked', async () => {
  bodies.length = 0;
  answer = (b) =>
    b.trigger === 'prefetch'
      ? 'SAY: My notice period is one month.'
      : 'SAY: I build payment systems.\nNEXT: What is your notice period? | Why are you leaving?';
  const { s, lines, shown } = make(true);
  s.onThemFinal('Tell me about yourself please.');
  await sleep(600);
  const suggests = bodies.filter((b) => b.trigger);
  assert.equal(suggests[0].trigger, 'auto');
  assert.equal(suggests[0].memory, '- Last call: promised a portfolio link.');
  assert.deepEqual(suggests.slice(1).map((b) => b.trigger), ['prefetch', 'prefetch']);
  assert.equal(suggests[1].webSearch, false);

  const before = bodies.length;
  lines.push({ source: 'them', text: "Great. And what's your notice period?", at: 2 });
  s.onThemFinal("Great. And what's your notice period?");
  const last = shown.at(-1)!;
  assert.equal(last.prepared, true);
  assert.match(last.text, /one month/);
  await sleep(400);
  // No fresh answer was requested for the prepared question (only new prefetches may follow).
  assert.ok(bodies.slice(before).every((b) => b.trigger === 'prefetch'));
  s.stop();
});

test('no preparing when switched off or on Pro; typed requests carry the request text', async () => {
  bodies.length = 0;
  answer = () => 'SAY: Sure.\nNEXT: What else? | Anything more?';
  const { s, shown } = make(false);
  s.onThemFinal('Could you walk me through your approach?');
  await sleep(600);
  assert.equal(bodies.filter((b) => b.trigger === 'prefetch').length, 0);

  s.suggestNow({ ask: 'Recap the last few minutes.' });
  await sleep(300);
  const typed = bodies.filter((b) => b.trigger === 'manual').at(-1)!;
  assert.equal(typed.ask, 'Recap the last few minutes.');
  assert.equal(shown.at(-1)?.ask, 'Recap the last few minutes.');
  s.stop();

  bodies.length = 0;
  const pro = make(true);
  pro.s.setTier('pro');
  pro.s.onThemFinal('Could you walk me through your approach?');
  await sleep(600);
  assert.equal(bodies.filter((b) => b.trigger === 'prefetch').length, 0);
  pro.s.stop();
});

test('auto-answers fire for languages without spaces and with other question marks', async () => {
  bodies.length = 0;
  answer = () => 'SAY: 下个月就可以开始。';
  const { s } = make(false);
  s.onThemFinal('你什么时候可以开始工作'); // no spaces, no question mark, but several words: answered once they finish
  await sleep(1_700);
  s.onThemFinal('好的'); // filler: one word
  await sleep(500);
  s.onThemFinal('آپ کب؟'); // short, but a question
  await sleep(500);
  assert.deepEqual(bodies.filter((b) => b.trigger).map((b) => b.trigger), ['auto', 'auto']);
  s.stop();
});

test('questions and requests are answered at once; statements only once they have finished', () => {
  assert.equal(asksForAnswer('What is your notice period?'), true);
  assert.equal(asksForAnswer('Tell me about a time you failed.'), true);
  assert.equal(asksForAnswer('Walk us through the architecture.'), true);
  assert.equal(asksForAnswer('We grew the team to forty people this year.'), false);
});

test('a statement waits for the end of the turn, and either side speaking again cancels it', async () => {
  bodies.length = 0;
  answer = () => 'SAY: That is impressive growth.';
  const { s } = make(false);
  s.onThemFinal('We grew the team to forty people this year.');
  await sleep(600);
  assert.equal(bodies.filter((b) => b.trigger).length, 0, 'not after every sentence');
  await sleep(1_100);
  assert.deepEqual(bodies.filter((b) => b.trigger).map((b) => b.trigger), ['auto']);

  bodies.length = 0;
  s.onThemFinal('Most of them joined the platform group.');
  await sleep(300);
  s.onThemSpeaking(); // they carry on
  s.onThemFinal('And the rest went to mobile, which was a big change for us.');
  await sleep(300);
  s.onMeSpeaking(); // the user answers before the pause is over
  await sleep(1_700);
  assert.equal(bodies.filter((b) => b.trigger).length, 0);
  s.stop();
});

test('"questions only" skips statements and "off" waits to be asked', async () => {
  bodies.length = 0;
  answer = () => 'SAY: Sure.';
  const q = make(false, 'questions');
  q.s.onThemFinal('We grew the team to forty people this year.');
  await sleep(1_700);
  assert.equal(bodies.filter((b) => b.trigger).length, 0);
  q.s.onThemFinal('How would you onboard them?');
  await sleep(500);
  assert.deepEqual(bodies.filter((b) => b.trigger).map((b) => b.trigger), ['auto']);
  q.s.stop();

  bodies.length = 0;
  const off = make(false, 'off');
  off.s.onThemFinal('How would you onboard them?');
  await sleep(500);
  assert.equal(bodies.filter((b) => b.trigger).length, 0);
  off.s.suggestNow();
  await sleep(300);
  assert.deepEqual(bodies.filter((b) => b.trigger).map((b) => b.trigger), ['manual']);
  off.s.stop();
});

test('an answer replaced or stopped before it finishes is closed, not left "writing"', async () => {
  bodies.length = 0;
  delayMs = 400;
  answer = () => 'SAY: Hello.';
  const { s, shown } = make(false);
  try {
    s.suggestNow();
    await sleep(50);
    s.suggestNow(); // a newer request replaces the first
    await sleep(50);
    const first = shown.filter((x) => x.id === 1).at(-1)!;
    assert.equal(first.done, true);
    assert.equal(first.superseded, true);
    s.stop(); // the second is cut off by the end of the call
    const second = shown.filter((x) => x.id === 2).at(-1)!;
    assert.equal(second.done, true);
    assert.equal(second.superseded, true);
    await sleep(500);
    assert.ok(shown.every((x) => x.id !== 2 || !x.text), 'nothing arrives after it was closed');
  } finally {
    delayMs = 0;
  }
});

test('manual-only mode never prepares or displays an automatic answer after a manual request', async () => {
  bodies.length = 0;
  answer = b => b.trigger === 'prefetch' ? 'SAY: One month.' : 'SAY: Hello.\nNEXT: What is your notice period?';
  const { s, shown } = make(true, 'off');
  s.suggestNow();
  await sleep(250);
  const before = shown.length;
  s.onThemFinal('What is your notice period?');
  await sleep(400);
  assert.equal(shown.length, before);
  assert.deepEqual(bodies.filter(b => b.trigger).map(b => b.trigger), ['manual']);
  s.stop();
});

test('a user reply invalidates prepared answers, and stop permanently prevents new work', async () => {
  bodies.length = 0;
  answer = b => b.trigger === 'prefetch' ? 'SAY: One month.' : 'SAY: Hello.\nNEXT: What is your notice period?';
  const { s, shown } = make(true);
  s.suggestNow();
  await sleep(250);
  assert.ok(bodies.some(b => b.trigger === 'prefetch'));
  s.onMeSpeaking();
  s.onThemFinal('What is your notice period?');
  assert.equal(shown.at(-1)?.prepared, undefined);
  s.stop();
  const before = bodies.length;
  s.onThemFinal('What is your notice period?');
  s.suggestNow();
  await s.warm();
  await sleep(450);
  assert.equal(bodies.length, before);
});

test('an answer finishing after the user starts replying cannot recreate stale predictions', async () => {
  bodies.length = 0;
  delayMs = 200;
  answer = () => 'SAY: Hello.\nNEXT: What is your notice period?';
  const { s } = make(true);
  try {
    s.suggestNow();
    await sleep(60);
    s.onMeSpeaking();
    await sleep(350);
    assert.equal(bodies.filter(b => b.trigger === 'prefetch').length, 0);
  } finally { delayMs = 0; s.stop(); }
});

test('small talk and goodbyes get no automatic answer; real questions and statements still do', () => {
  for (const t of ['Yeah. Yeah. I can see it.', 'Okay. Got it. Understood.', 'Alright? Same here, man. Thank you so much.', 'Have a good day. Bye bye.', 'Great, thanks, talk soon!'])
    assert.equal(isSmallTalk(t), true, t);
  for (const t of [
    'Okay. And do you have any customers currently in the market? Or no?',
    'Great talking to you. Bye! But first, what does it cost per month?',
    "I'm just going through the pricing page now.",
    'Yeah. No. I have seen something very similar.',
  ]) assert.equal(isSmallTalk(t), false, t);
});

test('no second automatic answer to a statement right after one; a question still gets one', async () => {
  bodies.length = 0;
  answer = () => 'SAY: Sounds good, thanks for your time.';
  const { s } = make(false);
  s.onThemFinal('Let me have a look at it tonight and I will email you my feedback.');
  await sleep(1_700);
  assert.equal(bodies.filter((b) => b.trigger).length, 1);
  s.onThemFinal('And we can take it from there, I think that works for both of us.');
  await sleep(1_700);
  assert.equal(bodies.filter((b) => b.trigger).length, 1, 'same moment: not answered twice');
  s.onThemFinal('By the way, which models are you using?');
  await sleep(500);
  assert.equal(bodies.filter((b) => b.trigger).length, 2);
  s.stop();
});

test('an answer being written to a statement is dropped when they carry on talking; one to a question is kept', async () => {
  bodies.length = 0;
  delayMs = 400;
  answer = () => 'SAY: Take your time.';
  try {
    const { s, shown } = make(false);
    s.onThemFinal("I'm just going through the pricing page now.");
    await sleep(1_600); // the end-of-turn pause is over: the answer is being written
    s.onThemSpeaking('How do');
    assert.equal(shown.at(-1)?.done, false, 'a word or two may be a false start');
    s.onThemSpeaking('How do credits get deducted');
    assert.equal(shown.at(-1)?.superseded, true);

    s.onThemFinal('How do credits get deducted?');
    await sleep(350); // asked: being written
    s.onThemSpeaking('Is it per minute or per token maybe');
    assert.notEqual(shown.at(-1)?.superseded, true, 'kept: the next question replaces it if needed');
    s.stop();
  } finally {
    delayMs = 0;
  }
});

test('a warning already shown in this call is not shown again; a new one is', async () => {
  bodies.length = 0;
  const notes = [
    'NOTE: Knowledge base only says Real Estate, so keep details general.',
    'NOTE: The knowledge base only says Real Estate; keep details general for now.',
    'NOTE: No pricing in your notes, so do not quote a number.',
  ];
  let n = 0;
  answer = () => `SAY: Happy to explain.\nPOINTS:\n- One point\n${notes[n++]}\nCUES: explain · point`;
  const { s, shown } = make(false);
  for (let i = 0; i < 3; i++) {
    s.suggestNow();
    await sleep(250);
  }
  const done = shown.filter((x) => x.done && !x.superseded).map((x) => x.text);
  assert.equal(done.length, 3);
  assert.match(done[0], /NOTE: Knowledge base only says Real Estate/);
  assert.doesNotMatch(done[1], /NOTE/, 'same warning again');
  assert.match(done[1], /CUES: explain · point/, 'the rest of the answer stays');
  assert.match(done[2], /NOTE: No pricing/);
  s.stop();
});
