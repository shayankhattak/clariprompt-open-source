import { z } from 'zod';
import type { CallSummary, TranscriptLineView } from './types';
import type { WorkflowState } from './workflow';
import { clientForContact } from './workspace';
import { IntakeSession } from './intake';

const scope = { contactId: z.string().max(300).nullable(), profileId: z.string().max(300).nullable() };
export const MemoryFactSchema = z.object({
  id: z.string().min(1).max(300), ...scope,
  kind: z.enum(['background', 'client', 'decision', 'commitment', 'preference']),
  label: z.string().trim().min(1).max(120), value: z.string().trim().min(1).max(2000),
  status: z.enum(['proposed', 'confirmed', 'source-backed']), callId: z.string().max(300).nullable(),
  sourceIds: z.array(z.string().max(300)).max(100).optional(),
  processing: z.enum(['allowed', 'local-only']).optional(), contextAllowed: z.boolean().optional(),
  updatedAt: z.number().finite().nonnegative(),
});
export const BusinessPolicySchema = z.object({
  active: z.boolean().optional(),
  id: z.string().min(1).max(300), ...scope, service: z.string().trim().min(1).max(120),
  currency: z.string().regex(/^[A-Z]{3}$/), unit: z.enum(['project', 'hour', 'day', 'month']),
  target: z.number().finite().positive().max(1e12).nullable(),
  minimum: z.number().finite().positive().max(1e12).nullable(),
  maxDiscount: z.number().finite().min(0).max(100).nullable(),
  objectives: z.string().max(2000), rules: z.string().max(3000),
}).refine(p => p.minimum === null || p.target === null || p.minimum <= p.target, 'Minimum price must not exceed the target.');
export const IntelligenceSchema = z.object({
  intakeExclusions: z.record(z.string().max(300), IntakeSession.shape.exclusions).default({}),
  profileGuards: z.record(z.string().max(300), z.object({ quarantined: z.boolean(), historyRestricted: z.boolean(), historyCutoffAt: z.number().finite().nonnegative().optional() })).default({}),
  sourceRestrictions: z.record(z.string().max(300), z.object({ referenceId: z.string().max(300), blocked: z.boolean(), profileId: z.string().max(300).optional() })).default({}),
  facts: z.array(MemoryFactSchema).max(5000).default([]),
  policies: z.array(BusinessPolicySchema).max(200).default([]),
  dismissed: z.array(z.string().max(600)).max(2000).default([]),
  followUpContacts: z.array(z.string().max(300)).max(5000).default([]),
  followUpConsentAt: z.record(z.string().max(300), z.number().finite().nonnegative()).default({}),
  forgotten: z.array(z.string().max(300)).max(50_000).default([]),
  automation: z.object({ learnFromCalls: z.boolean(), captureTasks: z.boolean(), draftFollowUps: z.boolean() })
    .default({ learnFromCalls: true, captureTasks: false, draftFollowUps: true }),
});
export type MemoryFact = z.infer<typeof MemoryFactSchema>;
export type BusinessPolicy = z.infer<typeof BusinessPolicySchema>;
export type Intelligence = z.infer<typeof IntelligenceSchema>;
export const emptyIntelligence = (): Intelligence => IntelligenceSchema.parse({});

export const ConversationSignalSchema = z.object({
  kind: z.enum(['contradiction', 'negotiation', 'opportunity', 'commitment']),
  text: z.string().min(1).max(1000), evidence: z.string().min(1).max(1000),
  suggestion: z.string().max(1000),
});
export type ConversationSignal = z.infer<typeof ConversationSignalSchema>;
export type LiveSignal = ConversationSignal & { id: string; source: string };

const norm = (s: string) => s.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
/** Ambiguous names are deliberately left unmatched. Email is the stable identity. */
export function resolveContact(s: WorkflowState, counterpart: string) {
  const key = norm(counterpart);
  if (!key) return undefined;
  const email = s.contacts.find(c => c.email && norm(c.email) === key);
  if (email) return email;
  const matches = s.contacts.filter(c => norm(c.name) === key || (!!c.company && norm(c.company) === key));
  return matches.length === 1 ? matches[0] : undefined;
}
export function counterpartKeys(s: WorkflowState, counterpart: string): string[] {
  const key = norm(counterpart), contact = resolveContact(s, counterpart);
  if (!key) return [];
  if (!contact && s.contacts.filter(c => norm(c.name) === key || (!!c.company && norm(c.company) === key)).length > 1) return [];
  return [...new Set([key, contact?.email, contact && resolveContact(s, contact.name)?.id === contact.id ? contact.name : ''].filter((v): v is string => !!v).map(norm))];
}
export function inScope(item: { contactId: string | null; profileId: string | null }, contactId: string | null, profileId: string | null) {
  return (!item.contactId || item.contactId === contactId) && (!item.profileId || item.profileId === profileId);
}
export function relevantPolicies(s: WorkflowState, counterpart: string, profileId: string | null) {
  const contactId = resolveContact(s, counterpart)?.id ?? null;
  const policies = s.intelligence.policies.filter(p => p.active !== false && inScope(p, contactId, profileId)).reverse()
    .sort((a, b) => Number(!!b.contactId) * 2 + Number(!!b.profileId) - Number(!!a.contactId) * 2 - Number(!!a.profileId));
  return policies.filter((p, i) => policies.findIndex(x => norm(x.service) === norm(p.service) && x.currency === p.currency && x.unit === p.unit) === i);
}
/** Explicit policies are first, so a long history cannot push a price floor out of the prompt. */
export function professionalContext(s: WorkflowState, counterpart: string, profileId: string | null, maxChars = 6000): string {
  const guard = profileId ? s.intelligence.profileGuards[profileId] : undefined;
  if (guard?.quarantined) return '';
  const contact = resolveContact(s, counterpart), contactId = contact?.id ?? null;
  const facts = s.intelligence.facts.filter(f =>
    f.status !== 'proposed' && f.processing !== 'local-only' && f.contextAllowed !== false && !s.intelligence.forgotten.includes(f.id)
    // Intake sources already reach the request through the profile itself; repeating them here only crowds out other memory.
    && !f.sourceIds?.length
    && (!f.profileId || !s.intelligence.profileGuards[f.profileId]?.quarantined)
    // After a withdrawal, facts learned from earlier calls may repeat the withdrawn information. Facts the user entered do not.
    && (!guard?.historyRestricted || !f.callId || f.updatedAt > (guard.historyCutoffAt ?? Number.MAX_SAFE_INTEGER))
    && inScope(f, contactId, profileId)).sort((a, b) => b.updatedAt - a.updatedAt);
  const policies = relevantPolicies(s, counterpart, profileId);
  const open = s.tasks.filter(t => !t.done && !!contactId && t.contactId === contactId);
  const clientId = clientForContact(s, contactId);
  const blockedSources = new Set(Object.values(s.intelligence.sourceRestrictions).filter(v => v.blocked).map(v => v.referenceId));
  const connected = clientId ? s.workspace.sources.filter(v => v.clientId === clientId && v.direction !== 'draft' && !blockedSources.has(v.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3).map(v => `IMPORTED ${v.kind} [${v.title}] (${new Date(v.updatedAt).toISOString().slice(0, 10)}): ${v.content}`) : [];
  const blocks = [
    ...policies.map(p => `BUSINESS POLICY [${p.service}]: currency ${p.currency}; per ${p.unit}; target ${p.target ?? 'unspecified'}; minimum ${p.minimum ?? 'unspecified'}; maximum discount ${p.maxDiscount === null ? 'unspecified' : p.maxDiscount + '%'}. Objectives: ${p.objectives}. Rules: ${p.rules}`),
    ...connected,
    ...facts.map(f => `${f.status === 'source-backed' ? 'SOURCE-BACKED (not individually confirmed)' : 'CONFIRMED'} ${f.kind} [${f.label}]: ${f.value} (updated ${new Date(f.updatedAt).toISOString().slice(0, 10)}${f.callId ? '; source call ' + f.callId : '; user supplied'})`),
    contact ? `CLIENT: ${contact.name}; ${contact.company}; ${contact.notes}` : '',
    ...open.map(t => `OPEN COMMITMENT: ${t.owner}: ${t.title}${t.due ? '; due ' + t.due : ''}`),
  ].filter(Boolean);
  let context = '';
  for (const block of blocks) {
    const next = context ? `\n${block}` : block;
    if (context.length + next.length <= maxChars) context += next;
    else if (block.startsWith('BUSINESS POLICY')) {
      const warning = '\nA matching business policy did not fit. Do not propose binding prices or terms without its complete rules.';
      if (context.length + warning.length <= maxChars) context += warning;
    }
  }
  return context;
}

/** Exact quote checks stop fabricated evidence being displayed as a transcript quotation. */
export function supportedSignals(signals: ConversationSignal[] | undefined, lines: { text: string }[]): ConversationSignal[] {
  return (signals ?? []).filter(s => lines.some(l => norm(l.text).includes(norm(s.evidence)))).slice(0, 8);
}

/** Cheap checks run on final speech only; semantic comparisons come from the notes model. */
export function liveSignals(s: WorkflowState, counterpart: string, profileId: string | null, lines: TranscriptLineView[]): LiveSignal[] {
  const result: LiveSignal[] = [];
  const policies = relevantPolicies(s, counterpart, profileId);
  for (const line of lines.filter(l => l.final).slice(-12)) {
    for (const p of policies) {
      // A named service avoids comparing an unrelated fee to this policy.
      if (policies.length > 1 && !norm(line.text).includes(norm(p.service))) continue;
      const add = (suffix: string, text: string, suggestion: string) => result.push({ id: `${line.id}:${p.id}:${suffix}`, kind: 'negotiation', text, evidence: line.text.slice(0, 1000), suggestion, source: `${p.service} policy` });
      const currencies: Record<string, string> = { USD: '\\$|USD', EUR: '€|EUR', GBP: '£|GBP' };
      const currency = currencies[p.currency] ?? p.currency;
      const amounts = [...line.text.matchAll(new RegExp(`(?:${currency})\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)`, 'gi'))];
      // Compare explicit matching units. Unqualified totals may represent a different scope.
      const unit = /(?:per|an?|\/)\s*(hour|hr|day|month|project)\b/i.exec(line.text)?.[1]?.toLowerCase();
      const matchingUnit = unit === p.unit || (unit === 'hr' && p.unit === 'hour');
      if (matchingUnit && p.minimum !== null) for (const amount of amounts) {
        const precedingCurrency = /\b(USD|EUR|GBP|CAD|AUD|NZD|SGD|HKD|PKR|INR|AED|SAR|JPY|CHF|CNY)\s*$/i.exec(line.text.slice(0, amount.index));
        if (precedingCurrency && precedingCurrency[1].toUpperCase() !== p.currency) continue;
        const value = Number(amount[1].replace(/,/g, ''));
        if (value < p.minimum) add('floor', `${line.source === 'me' ? 'Your quote' : 'Their offer'} of ${p.currency} ${value}/${p.unit} is below your minimum of ${p.minimum}.`, `Confirm the scope. Keep the price at or above ${p.currency} ${p.minimum}/${p.unit}, or reduce the scope.`);
      }
      const discount = /(?:discount\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:discount|off))/i.exec(line.text);
      if (discount && p.maxDiscount !== null && Number(discount[1] ?? discount[2]) > p.maxDiscount) add('discount', `The discussed discount exceeds your ${p.maxDiscount}% limit.`, 'Offer an allowed discount or adjust scope before agreeing.');
    }
  }
  return result.filter((v, i) => result.findIndex(x => x.id === v.id) === i && !s.intelligence.dismissed.includes(v.id)).slice(-6);
}

export interface LearnedCall { callId: string; profileId: string | null; counterpart: string; at: number; summary: Pick<CallSummary, 'title' | 'brainFacts' | 'myActions' | 'othersActions' | 'followUpEmail' | 'summary'> }
const stableKey = (text: string) => { let n = 2166136261; for (const ch of text) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); return (n >>> 0).toString(36); };
/** Device-only, idempotent after-call automation. Inferred facts remain proposals until confirmed. */
export function learnCall(s: WorkflowState, c: LearnedCall): void {
  const guard = c.profileId ? s.intelligence.profileGuards[c.profileId] : undefined;
  if (guard?.quarantined || (guard?.historyRestricted && c.at <= (guard.historyCutoffAt ?? Number.MAX_SAFE_INTEGER))) return;
  const contact = resolveContact(s, c.counterpart), contactId = s.links.find(l => l.callId === c.callId)?.contactId ?? contact?.id ?? null;
  if (contactId && !s.links.some(l => l.callId === c.callId)) s.links.push({ callId: c.callId, contactId, meetingId: null });
  const options = s.intelligence.automation;
  if (options.learnFromCalls) for (const value of c.summary.brainFacts.slice(0, 8)) {
    const id = `learn:${c.callId}:${stableKey(value)}`;
    if (s.intelligence.forgotten.includes(id)) continue;
    if (!value.trim() || s.intelligence.facts.some(f => f.profileId === c.profileId && norm(f.value) === norm(value))) continue;
    if (s.intelligence.facts.filter(f => f.status === 'proposed' && f.profileId === c.profileId).length >= 100) break;
    if (s.intelligence.facts.length >= 5000) break;
    s.intelligence.facts.push({ id, contactId, profileId: c.profileId, kind: contactId ? 'client' : 'background', label: c.summary.title.slice(0, 120) || 'From call', value: value.slice(0, 2000), status: 'proposed', callId: c.callId, updatedAt: c.at });
  }
  if (options.captureTasks) for (const [owner, titles, prefix] of [['Me', c.summary.myActions, 'mine:'], [contact?.name || 'Them', c.summary.othersActions, 'theirs:']] as const) {
    for (const title of titles) {
      const source = prefix + title.slice(0, 1000);
      if (s.tasks.some(t => t.callId === c.callId && t.source === source) || s.tasks.length >= 20000) continue;
      const date = /\b\d{4}-\d{2}-\d{2}\b/.exec(title)?.[0];
      s.tasks.push({ id: `auto:${c.callId}:${prefix}${stableKey(title)}`, title: title.slice(0, 1000), owner, due: date && z.iso.date().safeParse(date).success ? date : '', done: false, callId: c.callId, contactId, source });
    }
  }
  if (options.draftFollowUps && !s.followUps.some(d => d.callId === c.callId) && c.summary.followUpEmail && s.followUps.length < 20000) {
    s.followUps.push({ callId: c.callId, to: s.contacts.find(x => x.id === contactId)?.email || '', subject: c.summary.title.slice(0, 250), body: c.summary.followUpEmail.slice(0, 30000), bookingUrl: s.bookingUrl, reviewed: false });
    if (contactId && s.intelligence.followUpContacts.includes(contactId) && c.at >= (s.intelligence.followUpConsentAt[contactId] ?? Infinity) && s.links.some(l => l.callId === c.callId && l.meetingId) && !s.followUpDeliveries.some(j => j.callId === c.callId)) s.followUpDeliveries.push({ callId: c.callId, status: 'pending', attempts: 0, nextAt: c.at, error: '' });
  }
}
