/**
 * Sending a finished call somewhere else: a Slack channel (incoming webhook) or any webhook URL (Zapier, Make,
 * n8n, a CRM, your own server). The desktop app posts directly from the user's PC to the URL the user entered;
 * ClariPrompt's servers are not involved. This file builds the messages and checks the URLs (pure, testable).
 */
import { coachingStats } from './coaching';
import { callMarkdown } from './export';
import { MODES } from './modes';
import type { CallDetail } from './types';

export type IntegrationTarget = 'slack' | 'webhook';
export const isIntegrationTarget = (v: unknown): v is IntegrationTarget => v === 'slack' || v === 'webhook';

/** What the screens see: never the full URL or secret (they can be pasted into a channel by mistake). */
export interface IntegrationsView {
  deliveries?: { id: string; callId: string; target: IntegrationTarget; status: 'pending' | 'delivered' | 'failed'; attempts: number; nextAt: number; error: string }[];
  slack: { configured: boolean; auto: boolean; hint: string };
  webhook: { configured: boolean; auto: boolean; hint: string; signed: boolean };
  /** Include the full transcript in what is sent (off by default: summaries are usually enough). */
  includeTranscript: boolean;
}

/** A change from Settings. A URL or secret of '' removes it; undefined leaves it as it is. */
export interface IntegrationsPatch {
  slackUrl?: string;
  slackAuto?: boolean;
  webhookUrl?: string;
  webhookSecret?: string;
  webhookAuto?: boolean;
  includeTranscript?: boolean;
}

/** The outcome of one send, reported to the screens (automatic sends happen in the background). */
export interface IntegrationResult {
  target: IntegrationTarget;
  callId: string | null; // null for a test message
  ok: boolean;
  message: string;
  automatic: boolean;
}

export const TARGET_LABEL: Record<IntegrationTarget, string> = { slack: 'Slack', webhook: 'your webhook' };

/** Slack incoming webhooks only. (Workflow Builder URLs expect their own variables: use the generic webhook.) */
export function isSlackWebhookUrl(url: string): boolean {
  return /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/.test(url.trim());
}

/** HTTPS anywhere; plain HTTP only to this computer (a local n8n or script). No credentials in the URL. */
export function isWebhookUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return url.length <= 2_000;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

/** "hooks.slack.com/…/x9Kq": enough to recognize which URL is saved, not enough to use it. */
export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    const tail = url.replace(/\/+$/, '').slice(-4);
    return `${u.host}/…${tail}`;
  } catch {
    return '';
  }
}

const minutes = (c: CallDetail) => Math.max(1, Math.round((c.endedAt - c.startedAt) / 60_000));
const titleOf = (c: CallDetail) => c.summary?.title || c.title || 'Call';

/** Slack mrkdwn needs &, < and > escaped; a section holds at most 3,000 characters. */
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

/** A Slack message (Block Kit) with the summary, decisions and action items. */
export function slackMessage(c: CallDetail, o: { includeTranscript?: boolean } = {}): { text: string; blocks: unknown[] } {
  const title = titleOf(c);
  const meta = [new Date(c.startedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }), `${minutes(c)} min`];
  if (c.counterpart) meta.push(`with ${c.counterpart}`);
  if (c.profileName) meta.push(c.profileName);
  const blocks: unknown[] = [
    { type: 'header', text: { type: 'plain_text', text: clip(title, 150), emoji: false } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: esc(meta.join(' · ')) }] },
  ];
  const section = (heading: string, body: string) => {
    if (body.trim()) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: clip(`*${heading}*\n${esc(body)}`, 3_000) } });
  };
  const list = (items: string[]) => items.map((i) => `• ${i}`).join('\n');
  const s = c.summary;
  if (s) {
    section('Summary', s.summary);
    section('Decisions', list(s.decisions));
    section('My action items', list(s.myActions));
    section('Their action items', list(s.othersActions));
  } else if (c.notes) {
    section('Notes', c.notes.summary);
    section('Decisions', list(c.notes.decisions ?? []));
    section('My action items', list(c.notes.myActions));
    section('Their action items', list(c.notes.othersActions));
    section('Open questions', list(c.notes.openQuestions));
  } else {
    section('Call', c.preview ? `Started with: “${c.preview}”` : 'No summary for this call.');
  }
  if (o.includeTranscript && c.transcript.length) {
    const lines = c.transcript.map((l) => `${l.source === 'me' ? 'Me' : 'Them'}: ${l.text}`).join('\n');
    section('Transcript', lines); // clipped to Slack's section limit; the webhook carries the full text
  }
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: 'Sent from ClariPrompt' }] });
  // `text` is the notification preview and the fallback for clients that can't show blocks.
  return { text: clip(`${title}: ${s?.summary ?? c.notes?.summary ?? ''}`.trim(), 300), blocks: blocks.slice(0, 50) };
}

export const WEBHOOK_EVENT = 'call.completed';
export const WEBHOOK_VERSION = 1;

/** The JSON a generic webhook receives. Stable field names: automations depend on them (bump the version to change). */
export function webhookPayload(c: CallDetail, o: { includeTranscript?: boolean; sentAt?: number } = {}) {
  const s = c.summary;
  const coaching = coachingStats(c.transcript);
  return {
    event: WEBHOOK_EVENT,
    version: WEBHOOK_VERSION,
    sentAt: new Date(o.sentAt ?? Date.now()).toISOString(),
    call: {
      id: c.id,
      title: titleOf(c),
      startedAt: new Date(c.startedAt).toISOString(),
      endedAt: new Date(c.endedAt).toISOString(),
      durationMinutes: minutes(c),
      with: c.counterpart || null,
      profile: c.profileName,
      callType: c.mode ? MODES[c.mode].label : null,
      context: c.context || null,
    },
    summary: s
      ? { text: s.summary, keyPoints: s.keyPoints, decisions: s.decisions, myActions: s.myActions, theirActions: s.othersActions, followUpEmail: s.followUpEmail || null }
      : null,
    notes: !s && c.notes
      ? { text: c.notes.summary, keyPoints: c.notes.keyPoints, decisions: c.notes.decisions ?? [], myActions: c.notes.myActions, theirActions: c.notes.othersActions, openQuestions: c.notes.openQuestions }
      : null,
    speaking: coaching
      ? { mySharePct: coaching.talkSharePct, myQuestions: coaching.myQuestions, avgAnswerWords: coaching.avgTurnWords, fillersPer100Words: coaching.fillersPer100 }
      : null,
    /** The whole call as one Markdown document (handy for Notion or Google Docs steps). */
    markdown: callMarkdown(c, { transcript: !!o.includeTranscript }),
    transcript: o.includeTranscript ? c.transcript.map((l) => ({ speaker: l.source === 'me' ? 'me' : 'them', text: l.text, at: new Date(l.at).toISOString() })) : null,
  };
}

/** A harmless sample call for "Send a test message". */
export function sampleCall(now = Date.now()): CallDetail {
  return {
    id: 'test', startedAt: now - 30 * 60_000, endedAt: now, title: 'Test message from ClariPrompt', context: '', profileId: null,
    profileName: null, mode: null, hasSummary: true, lineCount: 0, preview: '', counterpart: '', transcript: [], suggestions: [], notes: null,
    file: null, profileExists: false,
    summary: {
      title: 'Test message from ClariPrompt', summary: 'If you can read this, ClariPrompt can send your call summaries here.', keyPoints: [],
      decisions: [], myActions: ['Nothing to do: this is a test.'], othersActions: [], followUpEmail: '', brainFacts: [],
    },
  };
}
