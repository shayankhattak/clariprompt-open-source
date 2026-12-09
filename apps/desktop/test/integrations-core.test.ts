import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { sampleCall } from '@clariprompt/shared/integrations';
import { deliver, DeliveryError, signature } from '../src/main/integrations-core';

/** A local receiver whose answer each test chooses. */
let reply: { status: number; body?: string; location?: string } = { status: 200 };
let last: { headers: IncomingHttpHeaders; body: string } | null = null;
let server: Server;
let base = '';

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      last = { headers: req.headers, body };
      res.writeHead(reply.status, reply.location ? { location: reply.location } : {});
      res.end(reply.body ?? '');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => server.close(() => r())));

const webhook = (secret?: string) => ({ target: 'webhook' as const, url: `${base}/hook`, secret, includeTranscript: false, version: '1.2.3' });

test('webhook: JSON body, event headers and a verifiable signature', async () => {
  reply = { status: 204 };
  const now = Date.UTC(2026, 10, 21, 12);
  await deliver(webhook('a-long-shared-secret-123'), sampleCall(now), fetch, now);
  assert.ok(last);
  const body = JSON.parse(last.body);
  assert.equal(body.event, 'call.completed');
  assert.equal(last.headers['x-clariprompt-event'], 'call.completed');
  assert.equal(last.headers['user-agent'], 'ClariPrompt/1.2.3');
  const ts = String(last.headers['x-clariprompt-timestamp']);
  assert.equal(ts, String(now / 1000));
  const expected = `sha256=${createHmac('sha256', 'a-long-shared-secret-123').update(`${ts}.${last.body}`).digest('hex')}`;
  assert.equal(last.headers['x-clariprompt-signature'], expected);
  assert.equal(signature('a-long-shared-secret-123', ts, last.body), expected);
});

test('webhook without a secret is sent unsigned', async () => {
  reply = { status: 200 };
  await deliver(webhook(), sampleCall(), fetch);
  assert.equal(last?.headers['x-clariprompt-signature'], undefined);
});

test('Slack: Block Kit body; a removed webhook gets a clear fix', async () => {
  reply = { status: 200, body: 'ok' };
  await deliver({ target: 'slack', url: `${base}/services/T/B/X`, includeTranscript: false, version: '1' }, sampleCall(), fetch);
  assert.ok(Array.isArray(JSON.parse(last!.body).blocks));
  assert.equal(last!.headers['x-clariprompt-signature'], undefined);
  reply = { status: 404, body: 'no_service' };
  await assert.rejects(deliver({ target: 'slack', url: `${base}/services/T/B/X`, includeTranscript: false, version: '1' }, sampleCall(), fetch), /webhook was removed/);
});

test('errors are sentences: bad status, redirects not followed, unreachable address', async () => {
  reply = { status: 500, body: 'boom' };
  await assert.rejects(deliver(webhook(), sampleCall(), fetch), /answered 500 \(boom\)/);
  reply = { status: 302, location: 'https://example.com/elsewhere' };
  await assert.rejects(deliver(webhook(), sampleCall(), fetch), /Couldn't reach/);
  await assert.rejects(deliver({ ...webhook(), url: 'http://127.0.0.1:1/x' }, sampleCall(), fetch), /Couldn't reach/);
});

test('retries reuse the delivery identity and distinguish transient from permanent receiver failures', async () => {
  const delivery = { ...webhook(), deliveryId: 'stable-delivery-identity' };
  reply = { status: 503 };
  await assert.rejects(deliver(delivery, sampleCall()), e => e instanceof DeliveryError && e.retryable);
  assert.equal(last?.headers['x-clariprompt-delivery'], delivery.deliveryId);
  reply = { status: 200 };
  await deliver(delivery, sampleCall()); assert.equal(last?.headers['x-clariprompt-delivery'], delivery.deliveryId);
  reply = { status: 401 };
  await assert.rejects(deliver(delivery, sampleCall()), e => e instanceof DeliveryError && !e.retryable);
  reply = { status: 429 };
  await assert.rejects(deliver(delivery, sampleCall()), e => e instanceof DeliveryError && e.retryable);
});
