import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callMarkdown } from '../src/export';
import { isSlackWebhookUrl, isWebhookUrl, maskUrl, sampleCall, slackMessage, webhookPayload } from '../src/integrations';
import type { CallDetail } from '../src/types';

const call = (over: Partial<CallDetail> = {}): CallDetail => ({
  ...sampleCall(Date.UTC(2026, 10, 21, 10, 30)),
  id: 'c1', title: 'Discovery call', counterpart: 'Lena <GreenLeaf> & Co', profileName: 'Sales', mode: 'sales',
  transcript: [
    { source: 'them', text: 'What does the basic package cost?', at: Date.UTC(2026, 10, 21, 10, 1) },
    { source: 'me', text: 'It is 1,500 dollars and takes three weeks.', at: Date.UTC(2026, 10, 21, 10, 2) },
  ],
  summary: {
    title: 'Discovery call', summary: 'Lena wants a store by March <soon>.', keyPoints: ['Budget 5k'], decisions: ['Start with Basic'],
    myActions: ['Send quote by Friday'], othersActions: ['Share brand assets'], followUpEmail: 'Hi Lena,', brainFacts: [],
  },
  ...over,
});

test('only real Slack incoming-webhook URLs are accepted for Slack', () => {
  assert.equal(isSlackWebhookUrl('https://hooks.slack.com/services/T000/B000/XXXXabc123'), true);
  assert.equal(isSlackWebhookUrl('http://hooks.slack.com/services/T000/B000/XXXX'), false);
  assert.equal(isSlackWebhookUrl('https://hooks.slack.com/workflows/T000/A000/123/abc'), false);
  assert.equal(isSlackWebhookUrl('https://hooks.slack.com.evil.example/services/T/B/X'), false);
});

test('webhooks need https, except to this computer, and no credentials in the URL', () => {
  assert.equal(isWebhookUrl('https://hooks.zapier.com/hooks/catch/123/abc/'), true);
  assert.equal(isWebhookUrl('http://localhost:5678/webhook/clariprompt'), true);
  assert.equal(isWebhookUrl('http://127.0.0.1:8080/x'), true);
  assert.equal(isWebhookUrl('http://example.com/hook'), false);
  assert.equal(isWebhookUrl('https://user:pass@example.com/hook'), false);
  assert.equal(isWebhookUrl('file:///C:/x'), false);
  assert.equal(isWebhookUrl('not a url'), false);
});

test('saved URLs are shown masked', () => {
  assert.equal(maskUrl('https://hooks.slack.com/services/T000/B000/XXXXabc123'), 'hooks.slack.com/…c123');
  assert.equal(maskUrl('nope'), '');
});

test('Slack message: summary and tasks, mrkdwn escaped, transcript only on request', () => {
  const m = slackMessage(call());
  const json = JSON.stringify(m);
  assert.match(json, /Send quote by Friday/);
  assert.match(json, /Lena &lt;GreenLeaf&gt; &amp; Co/);
  assert.match(json, /store by March &lt;soon&gt;/);
  assert.doesNotMatch(json, /basic package cost/);
  assert.match(JSON.stringify(slackMessage(call(), { includeTranscript: true })), /Them: What does the basic package cost\?/);
  // Slack limits: sections ≤ 3,000 characters, header ≤ 150.
  const long = slackMessage(call({ summary: { ...call().summary!, title: 'T'.repeat(400), summary: 'x'.repeat(10_000) } }));
  for (const b of long.blocks as { type: string; text?: { text: string } }[]) {
    if (b.type === 'section') assert.ok(b.text!.text.length <= 3_000);
    if (b.type === 'header') assert.ok(b.text!.text.length <= 150);
  }
});

test('webhook payload: stable fields, Markdown copy, transcript only on request', () => {
  const p = webhookPayload(call(), { sentAt: Date.UTC(2026, 10, 21, 11) });
  assert.equal(p.event, 'call.completed');
  assert.equal(p.version, 1);
  assert.equal(p.call.with, 'Lena <GreenLeaf> & Co');
  assert.equal(p.call.callType, 'Sales calls');
  assert.deepEqual(p.summary?.myActions, ['Send quote by Friday']);
  assert.equal(p.transcript, null);
  assert.doesNotMatch(p.markdown, /## Transcript/);
  const full = webhookPayload(call(), { includeTranscript: true });
  assert.equal(full.transcript?.[1].speaker, 'me');
  assert.match(full.markdown, /## Transcript/);
});

test('Markdown export can leave the transcript out', () => {
  assert.match(callMarkdown(call()), /## Transcript/);
  assert.doesNotMatch(callMarkdown(call(), { transcript: false }), /## Transcript/);
});
