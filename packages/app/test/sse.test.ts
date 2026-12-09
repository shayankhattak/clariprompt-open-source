import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SseParser } from '../src/engine/sse';

test('parses events split across arbitrary chunk boundaries', () => {
  const got: unknown[] = [];
  const p = new SseParser((e) => got.push(e));
  const stream = 'data: {"type":"status","status":"thinking"}\n\ndata: {"type":"delta","text":"SAY: hi"}\n\ndata: {"type":"done"}\n\n';
  for (let i = 0; i < stream.length; i += 7) p.feed(stream.slice(i, i + 7));
  assert.deepEqual(got, [{ type: 'status', status: 'thinking' }, { type: 'delta', text: 'SAY: hi' }, { type: 'done' }]);
});

test('ignores comments, keep-alives and malformed events; handles CRLF', () => {
  const got: unknown[] = [];
  const p = new SseParser((e) => got.push(e));
  p.feed(': keep-alive\r\n\r\ndata: not json\r\n\r\ndata: {"type":"done"}\r\n\r\n');
  assert.deepEqual(got, [{ type: 'done' }]);
});

test('an unfinished event waits for the rest', () => {
  const got: unknown[] = [];
  const p = new SseParser((e) => got.push(e));
  p.feed('data: {"type":"delta","text":"a"}');
  assert.equal(got.length, 0);
  p.feed('\n\n');
  assert.equal(got.length, 1);
});

test('CRLF and CR separators survive every possible network chunk boundary', () => {
  for (const ending of ['\r\n', '\r', '\n']) {
    const text = `data: {"type":"delta","text":"hello"}${ending}${ending}data: {"type":"done"}${ending}${ending}`;
    for (let split = 0; split <= text.length; split++) {
      const events: unknown[] = [];
      const parser = new SseParser(e => events.push(e));
      parser.feed(text.slice(0, split));
      parser.feed(text.slice(split));
      assert.deepEqual(events, [{type:'delta',text:'hello'}, {type:'done'}], `${JSON.stringify(ending)} at ${split}`);
    }
  }
});
