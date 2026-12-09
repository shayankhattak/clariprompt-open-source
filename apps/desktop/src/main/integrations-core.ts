/**
 * Delivery of a call to Slack or a webhook, straight from this PC (no Electron here, so it can be tested).
 * Webhook requests can be signed so the receiver knows they came from this user's ClariPrompt:
 *   X-ClariPrompt-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>" with the shared secret>
 *   X-ClariPrompt-Timestamp: <unix seconds>   (reject old timestamps to stop replays)
 */
import { createHmac } from 'node:crypto';
import { slackMessage, webhookPayload, WEBHOOK_EVENT, type IntegrationTarget } from '@clariprompt/shared/integrations';
import type { CallDetail } from '@clariprompt/shared/types';

const TIMEOUT_MS = 15_000;

export function signature(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

export interface Delivery {
  deliveryId?: string;
  target: IntegrationTarget;
  url: string;
  secret?: string;
  includeTranscript: boolean;
  version: string;
}

export class DeliveryError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

/** Sends the call. Resolves when the receiver accepted it; rejects with a sentence the user can act on. */
export async function deliver(d: Delivery, call: CallDetail, send: typeof fetch = fetch, now = Date.now()): Promise<void> {
  const body = JSON.stringify(d.target === 'slack' ? slackMessage(call, { includeTranscript: d.includeTranscript }) : webhookPayload(call, { includeTranscript: d.includeTranscript, sentAt: now }));
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': `ClariPrompt/${d.version}` };
  if (d.target === 'webhook') {
    const timestamp = String(Math.floor(now / 1000));
    headers['x-clariprompt-event'] = WEBHOOK_EVENT;
    headers['x-clariprompt-delivery'] = d.deliveryId ?? crypto.randomUUID();
    headers['x-clariprompt-timestamp'] = timestamp;
    if (d.secret) headers['x-clariprompt-signature'] = signature(d.secret, timestamp, body);
  }
  let res: Response;
  try {
    // No redirects: a webhook that moved should be updated in Settings, not followed silently.
    res = await send(d.url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new DeliveryError(timedOut ? 'The receiver did not answer in time.' : "Couldn't reach the address. Check your internet connection and the URL.", true);
  }
  if (res.ok) return;
  const detail = (await res.text().catch(() => '')).slice(0, 120).trim();
  if (d.target === 'slack' && (res.status === 403 || res.status === 404 || /no_service|invalid_token|channel_not_found|channel_is_archived/.test(detail))) {
    throw new DeliveryError('Slack refused the message: the webhook was removed or its channel is gone. Create a new webhook and paste it in Settings.', false);
  }
  throw new DeliveryError(`The receiver answered ${res.status}${detail ? ` (${detail})` : ''}.`, res.status === 429 || res.status >= 500 || res.status === 408);
}
