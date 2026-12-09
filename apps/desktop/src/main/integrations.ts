/**
 * Slack and webhook settings for the signed-in account, and sending calls to them.
 * URLs and the signing secret work like passwords, so they are encrypted with Windows (safeStorage) in the
 * account's own folder and never shown back in full. Automatic sends go out once per call, after its first
 * summary, in the background.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import {
  isSlackWebhookUrl,
  isWebhookUrl,
  maskUrl,
  sampleCall,
  TARGET_LABEL,
  type IntegrationResult,
  type IntegrationsPatch,
  type IntegrationsView,
  type IntegrationTarget,
} from '@clariprompt/shared/integrations';
import { deliver, DeliveryError } from './integrations-core';
import { createHash, randomUUID } from 'node:crypto';
import { deliveryFailure, type DeliveryJob } from '@clariprompt/shared/delivery';
import { getCall } from './calls';
import { dataDir } from './paths';
import { APP_VERSION } from './service/config';
import { loadSession, previewAccount } from './service/session';

interface Stored {
  slackUrl?: string; // encrypted, base64
  slackAuto?: boolean;
  webhookUrl?: string;
  webhookSecret?: string;
  webhookAuto?: boolean;
  includeTranscript?: boolean;
  /** Calls already sent automatically (newest last), so a later Pro summary doesn't post twice. */
  autoSent?: string[];
  jobs?: (DeliveryJob & { includeTranscript: boolean })[];
}

const signedIn = () => !!(previewAccount()?.email || loadSession()?.email);
const file = () => path.join(dataDir(), 'integrations.json');

function read(): Stored {
  if (!signedIn() || !existsSync(file())) return {};
  try {
    const v: unknown = JSON.parse(readFileSync(file(), 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Stored) : {};
  } catch {
    return {};
  }
}

function write(s: Stored): void {
  mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
}

const seal = (plain: string) => safeStorage.encryptString(plain).toString('base64');
function open(sealed: string | undefined): string {
  if (!sealed) return '';
  try {
    return safeStorage.decryptString(Buffer.from(sealed, 'base64'));
  } catch {
    return ''; // encrypted under another Windows user: treat as not set
  }
}

export function integrationsView(): IntegrationsView {
  const s = read();
  const slack = open(s.slackUrl);
  const webhook = open(s.webhookUrl);
  return {
    slack: { configured: !!slack, auto: !!slack && !!s.slackAuto, hint: slack ? maskUrl(slack) : '' },
    webhook: { configured: !!webhook, auto: !!webhook && !!s.webhookAuto, hint: webhook ? maskUrl(webhook) : '', signed: !!open(s.webhookSecret) },
    deliveries: (s.jobs ?? []).slice(-100).reverse().map(({ destination: _destination, includeTranscript: _include, ...job }) => job),
    includeTranscript: !!s.includeTranscript,
  };
}

export function updateIntegrations(patch: IntegrationsPatch): IntegrationsView {
  if (!signedIn()) throw new Error('Sign in before connecting Slack or a webhook.');
  const sets = [patch.slackUrl, patch.webhookUrl, patch.webhookSecret].some((v) => typeof v === 'string' && v.trim());
  if (sets && !safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is not available, so ClariPrompt cannot store this address safely.');
  const s = read();
  if (typeof patch.slackUrl === 'string') {
    const url = patch.slackUrl.trim();
    if (url && !isSlackWebhookUrl(url)) throw new Error('That is not a Slack incoming-webhook URL. It starts with https://hooks.slack.com/services/');
    s.slackUrl = url ? seal(url) : undefined;
    if (!url) s.slackAuto = false;
  }
  if (typeof patch.webhookUrl === 'string') {
    const url = patch.webhookUrl.trim();
    if (url && !isWebhookUrl(url)) throw new Error('Enter an https:// address (plain http:// works only for this computer, e.g. a local n8n).');
    s.webhookUrl = url ? seal(url) : undefined;
    if (!url) { s.webhookAuto = false; s.webhookSecret = undefined; }
  }
  if (typeof patch.webhookSecret === 'string') {
    const secret = patch.webhookSecret.trim();
    if (secret && secret.length < 16) throw new Error('Use a signing secret of at least 16 characters.');
    s.webhookSecret = secret ? seal(secret.slice(0, 200)) : undefined;
  }
  if (typeof patch.slackAuto === 'boolean') s.slackAuto = patch.slackAuto;
  if (typeof patch.webhookAuto === 'boolean') s.webhookAuto = patch.webhookAuto;
  if (typeof patch.includeTranscript === 'boolean') s.includeTranscript = patch.includeTranscript;
  write(s);
  return integrationsView();
}

function delivery(target: IntegrationTarget, s: Stored) {
  const url = open(target === 'slack' ? s.slackUrl : s.webhookUrl);
  if (!url) throw new Error(`Connect ${target === 'slack' ? 'Slack' : 'a webhook'} in Settings → Integrations first.`);
  return { target, url, secret: target === 'webhook' ? open(s.webhookSecret) || undefined : undefined, includeTranscript: !!s.includeTranscript, version: APP_VERSION };
}

const destination = (target: IntegrationTarget, s: Stored) => { const { version: _version, ...destination } = delivery(target, s); return createHash('sha256').update(JSON.stringify(destination)).digest('hex'); };
let draining: Promise<void> | null = null;

function enqueue(target: IntegrationTarget, callId: string, manual = false): void {
  const s = read(), jobs = s.jobs ?? [];
  const previous = jobs.find(j => j.callId === callId && j.target === target);
  if (previous) {
    if (manual && previous.status === 'failed') {
      previous.status = 'pending'; previous.attempts = 0; previous.nextAt = 0; previous.error = '';
      // Explicit retry after editing a destination uses that newly approved destination.
      previous.destination = destination(target, s);
      previous.includeTranscript = previous.includeTranscript && !!s.includeTranscript;
      write({ ...s, jobs });
    }
    return;
  }
  if (jobs.length >= 5000) throw new Error('Delivery history is full. Export your calls before starting more automatic deliveries.');
  getCall(callId);
  jobs.push({ id: randomUUID(), callId, target, destination: destination(target, s), status: 'pending', attempts: 0, nextAt: 0, error: '',
    includeTranscript: !!s.includeTranscript });
  write({ ...s, jobs });
}

/** Persisted per-destination queue. A crash leaves the job pending with its stable delivery ID. */
export function drainDeliveries(report: (r: IntegrationResult) => void): Promise<void> {
  if (draining) return draining;
  draining = (async () => {
    if (!signedIn()) return;
    const directory = dataDir();
    const due = (read().jobs ?? []).filter(j => j.status === 'pending' && j.nextAt <= Date.now());
    for (const job of due) {
      if (!signedIn() || dataDir() !== directory) return;
      let state = read();
      const current = state.jobs?.find(j => j.id === job.id);
      if (!current || current.status !== 'pending') continue;
      let next = current;
      try {
        if (destination(job.target, state) !== job.destination) throw new DeliveryError('The destination changed. Review it in Settings and retry this delivery.', false);
        const call = getCall(job.callId); // deleted calls are never sent later; content stays in the call database
        await deliver({ ...delivery(job.target, state), includeTranscript: job.includeTranscript && !!state.includeTranscript, deliveryId: job.id }, call);
        next = { ...current, status: 'delivered', attempts: current.attempts + 1, error: '' };
      } catch (e) {
        next = { ...current, ...deliveryFailure(current, e instanceof Error ? e.message : 'Delivery failed.', e instanceof DeliveryError && e.retryable, Date.now()) };
      }
      if (!signedIn() || dataDir() !== directory) return;
      // Preserve configuration changes and other jobs saved while the request was in flight.
      state = read();
      write({ ...state, jobs: (state.jobs ?? []).map(j => j.id === next.id ? next : j) });
      report({ target: next.target, callId: next.callId, automatic: true, ok: next.status === 'delivered',
        message: next.status === 'delivered' ? `Sent to ${TARGET_LABEL[next.target]}.` : next.status === 'pending' ? `${next.error} A retry is queued.` : next.error });
    }
  })().finally(() => { draining = null; });
  return draining;
}

export async function sendCall(target: IntegrationTarget, callId: string): Promise<void> {
  enqueue(target, callId, true);
  await drainDeliveries(() => {});
  const job = read().jobs?.find(j => j.callId === callId && j.target === target);
  if (job?.status !== 'delivered') throw new Error(job?.status === 'pending' ? 'Delivery is queued and will retry while ClariPrompt is running.' : job?.error || 'Delivery failed.');
}
export async function retryDelivery(id: string): Promise<void> {
  const s = read(), job = s.jobs?.find(j => j.id === id);
  if (!job || job.status === 'delivered') return;
  job.status = 'pending'; job.nextAt = 0; job.attempts = 0; job.error = ''; job.destination = destination(job.target, s);
  job.includeTranscript = job.includeTranscript && !!s.includeTranscript;
  write(s);
}
export async function sendTest(target: IntegrationTarget): Promise<void> { await deliver(delivery(target, read()), sampleCall()); }

export function autoSend(callId: string, report: (r: IntegrationResult) => void): void {
  const s = read();
  if (s.autoSent?.includes(callId)) return; // legacy successful/attempted sends are not replayed on upgrade
  for (const target of ['slack', 'webhook'] as const) {
    if (!(target === 'slack' ? s.slackAuto && s.slackUrl : s.webhookAuto && s.webhookUrl)) continue;
    try { enqueue(target, callId); }
    catch (e) { report({ target, callId, automatic: true, ok: false, message: e instanceof Error ? e.message : 'Could not queue delivery.' }); }
  }
  void drainDeliveries(report);
}
