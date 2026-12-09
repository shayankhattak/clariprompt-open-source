import { z } from 'zod';
import { BookingSettingsSchema } from './scheduling';
import { FollowUpDeliverySchema } from './follow-ups';
import { WorkspaceState, emptyWorkspace, invalidateWorkEvidence } from './workspace';
import { WorkspaceAction, applyWorkspaceAction, captureWorkCall, mergeWorkspace } from './workspace-actions';
import { safeHttps } from './links';
export { safeHttps } from './links';
import type { CallDetail, Profile } from './types';
import { BusinessPolicySchema, IntelligenceSchema, MemoryFactSchema, emptyIntelligence, learnCall, professionalContext } from './intelligence';
import { mergeExclusions } from './intake';

const id = z.string().min(1).max(300);
const text = z.string().max(6000);
const stamp = z.number().finite().nonnegative();
const url = z.string().max(2000).refine(v => !v || !!safeHttps(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(v), 'Use an HTTPS URL without credentials.');
export const ContactSchema = z.object({ id, name: z.string().trim().min(1).max(120), email: z.union([z.email().max(254), z.literal('')]), company: z.string().max(160), profileId: id.nullable(), notes: text });
export const MeetingSchema = z.object({ id, eventType: id, title: z.string().max(250), startsAt: stamp, endsAt: stamp, status: z.enum(['active', 'canceled']), joinUrl: url, attendees: z.array(z.object({ name: z.string().max(120), email: z.email().max(254), answers: z.array(z.object({ question: z.string().max(500), answer: z.string().max(2000) })).max(30), cancelUrl: url, rescheduleUrl: url })).max(100) });
export type Meeting = z.infer<typeof MeetingSchema>;
export const SchedulerStateSchema = z.object({ settings: BookingSettingsSchema.nullable().optional(), connected: z.boolean(), bookingUrl: url, syncedAt: stamp.nullable(), meetings: z.array(MeetingSchema).max(100), truncated: z.boolean().default(false) });
export type SchedulerState = z.infer<typeof SchedulerStateSchema>;
export const TaskSchema = z.object({ id, title: z.string().trim().min(1).max(1000), owner: z.string().max(254), due: z.union([z.literal(''), z.iso.date()]), done: z.boolean(), callId: id.nullable(), contactId: id.nullable(), source: z.string().max(1200) });
export const FollowUpSchema = z.object({ callId: id, to: z.union([z.email().max(254), z.literal('')]), subject: z.string().max(250), body: z.string().max(30000), bookingUrl: url, reviewed: z.boolean() });
export const WorkflowSchema = z.object({
  contacts: z.array(ContactSchema).max(5000), meetings: z.array(MeetingSchema).max(100),
  mappings: z.array(z.object({ eventType: id, profileId: id.nullable() })).max(500),
  links: z.array(z.object({ callId: id, meetingId: id.nullable(), contactId: id.nullable() })).max(20000),
  tasks: z.array(TaskSchema).max(20000), followUps: z.array(FollowUpSchema).max(20000), bookingUrl: url,
  intelligence: IntelligenceSchema.default(() => emptyIntelligence()),
  followUpDeliveries: z.array(FollowUpDeliverySchema).max(20000).default([]),
  workspace: WorkspaceState.default(() => emptyWorkspace()),
});
export type WorkflowState = z.infer<typeof WorkflowSchema>;
export type Contact = z.infer<typeof ContactSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type FollowUp = z.infer<typeof FollowUpSchema>;
export const emptyWorkflow = (): WorkflowState => WorkflowSchema.parse({ contacts: [], meetings: [], mappings: [], links: [], tasks: [], followUps: [], bookingUrl: '' });
export const WorkflowAction = z.discriminatedUnion('type', [
  ...WorkspaceAction.options,
  z.object({ type: z.literal('import'), scheduler: SchedulerStateSchema }),
  z.object({ type: z.literal('contact'), contact: ContactSchema }),
  z.object({ type: z.literal('remove-contact'), id }),
  z.object({ type: z.literal('map'), eventType: id, profileId: id.nullable() }),
  z.object({ type: z.literal('link'), callId: id, meetingId: id.nullable(), contactId: id.nullable() }),
  z.object({ type: z.literal('task'), task: TaskSchema }),
  z.object({ type: z.literal('remove-task'), id }),
  z.object({ type: z.literal('follow-up'), draft: FollowUpSchema }),
  z.object({ type: z.literal('booking-url'), url }),
  z.object({ type: z.literal('forget-meetings') }),
  z.object({ type: z.literal('memory-fact'), fact: MemoryFactSchema }),
  z.object({ type: z.literal('forget-fact'), id }),
  z.object({ type: z.literal('business-policy'), policy: BusinessPolicySchema }),
  z.object({ type: z.literal('remove-policy'), id }),
  z.object({ type: z.literal('dismiss-signal'), id: z.string().max(600) }),
  z.object({ type: z.literal('intelligence-options'), options: IntelligenceSchema.shape.automation }),
  z.object({ type: z.literal('follow-up-consent'), contactId: id, enabled: z.boolean() }),
  z.object({ type: z.literal('follow-up-delivery'), delivery: FollowUpDeliverySchema }),
  z.object({ type: z.literal('learn-call'), callId: id, profileId: id.nullable(), counterpart: z.string().max(120), at: stamp,
    summary: z.object({ title: z.string().max(6000), summary: z.string().max(30000), brainFacts: z.array(z.string().max(6000)).max(50), myActions: z.array(z.string().max(6000)).max(100), othersActions: z.array(z.string().max(6000)).max(100), followUpEmail: z.string().max(30000) }) }),
]);
export type WorkflowAction = z.infer<typeof WorkflowAction>;
const upsert = <T>(items: T[], item: T, key: (v: T) => string): T[] => [...items.filter(v => key(v) !== key(item)), item];
export function reduceWorkflow(previous: WorkflowState, raw: WorkflowAction): WorkflowState {
  const a = WorkflowAction.parse(raw), s = WorkflowSchema.parse(previous);
  switch (a.type) {
    case 'import':
      s.meetings = a.scheduler.meetings;
      s.bookingUrl = a.scheduler.bookingUrl;
      for (const meeting of s.meetings) for (const p of meeting.attendees) {
        const email = p.email.toLowerCase();
        if (!s.contacts.some(c => c.email.toLowerCase() === email)) s.contacts.push({ id: crypto.randomUUID(), name: p.name || email, email, company: '', profileId: null, notes: '' });
      }
      break;
    case 'contact':
      if (a.contact.email && s.contacts.some(c => c.id !== a.contact.id && c.email.toLowerCase() === a.contact.email.toLowerCase())) throw Error('A contact with that email already exists.');
      s.contacts = upsert(s.contacts, { ...a.contact, email: a.contact.email.toLowerCase() }, c => c.id); break;
    case 'remove-contact':
      s.workspace.clients = s.workspace.clients.map(c => ({ ...c, contactIds: c.contactIds.filter(id => id !== a.id) }));
      s.workspace.commitments = s.workspace.commitments.map(c => c.contactId === a.id ? { ...c, contactId: null } : c);
      s.intelligence.followUpContacts = s.intelligence.followUpContacts.filter(id => id !== a.id);
      delete s.intelligence.followUpConsentAt[a.id];
      // Client-specific knowledge must never become global when its contact is removed.
      s.intelligence.facts = s.intelligence.facts.filter(f => f.contactId !== a.id);
      s.intelligence.policies = s.intelligence.policies.filter(p => p.contactId !== a.id);
      s.contacts = s.contacts.filter(c => c.id !== a.id);
      s.links = s.links.map(l => l.contactId === a.id ? { ...l, contactId: null } : l);
      s.tasks = s.tasks.map(t => t.contactId === a.id ? { ...t, contactId: null } : t); break;
    case 'map': s.mappings = upsert(s.mappings, a, m => m.eventType); break;
    case 'link':
      if (a.contactId && !s.contacts.some(c => c.id === a.contactId)) throw Error('Contact no longer exists.');
      s.links = upsert(s.links, a, l => l.callId); break;
    case 'task':
      // Accepting the same generated action twice must not create two tasks.
      if (a.task.source && s.tasks.some(t => t.id !== a.task.id && t.source === a.task.source && t.callId === a.task.callId)) return previous;
      s.tasks = upsert(s.tasks, a.task, t => t.id);
      s.workspace.commitments = s.workspace.commitments.map(c => {
        if (c.taskId !== a.task.id) return c;
        const status = a.task.done ? 'completed' as const : c.status === 'completed' ? 'open' as const : c.status;
        const note = [c.due !== a.task.due ? `Task deadline changed from ${c.due || 'unspecified'} to ${a.task.due || 'unspecified'}.` : '', c.status !== status ? `Task status changed to ${status}.` : ''].filter(Boolean).join(' ');
        return { ...c, title: a.task.title, due: a.task.due, status, updatedAt: note ? Date.now() : c.updatedAt, changes: note ? [...c.changes, { at: Date.now(), note }].slice(-50) : c.changes };
      }); break;
    case 'remove-task': s.tasks = s.tasks.filter(t => t.id !== a.id); s.workspace.commitments = s.workspace.commitments.map(c => c.taskId === a.id ? { ...c, taskId: null } : c); break;
    case 'follow-up': s.followUps = upsert(s.followUps, a.draft, d => d.callId); break;
    case 'booking-url': s.bookingUrl = a.url; break;
    case 'forget-meetings': s.meetings = []; break;
    case 'memory-fact':
      if (s.intelligence.facts.some(f => f.id === a.fact.id && f.value !== a.fact.value)) invalidateWorkEvidence(s.workspace, 'memory:' + a.fact.id);
      if (a.fact.contactId && !s.contacts.some(c => c.id === a.fact.contactId)) throw Error('Contact no longer exists.');
      s.intelligence.facts = upsert(s.intelligence.facts, a.fact, f => f.id); break;
    case 'forget-fact': invalidateWorkEvidence(s.workspace, 'memory:' + a.id, true); s.intelligence.facts = s.intelligence.facts.filter(f => f.id !== a.id); s.intelligence.forgotten = [...s.intelligence.forgotten.filter(id => id !== a.id), a.id]; break;
    case 'business-policy':
      if (s.intelligence.policies.some(p => p.id === a.policy.id && JSON.stringify(p) !== JSON.stringify(a.policy))) invalidateWorkEvidence(s.workspace, 'policy:' + a.policy.id);
      if (a.policy.contactId && !s.contacts.some(c => c.id === a.policy.contactId)) throw Error('Contact no longer exists.');
      s.intelligence.policies = upsert(s.intelligence.policies, a.policy, p => p.id); break;
    case 'remove-policy': invalidateWorkEvidence(s.workspace, 'policy:' + a.id, true); s.intelligence.policies = s.intelligence.policies.filter(p => p.id !== a.id); break;
    case 'dismiss-signal': s.intelligence.dismissed = [...s.intelligence.dismissed.filter(id => id !== a.id), a.id].slice(-2000); break;
    case 'intelligence-options': s.intelligence.automation = a.options; break;
    case 'follow-up-consent':
      if (!s.contacts.some(c => c.id === a.contactId && c.email)) throw Error('Choose a contact with an email address.');
      s.intelligence.followUpContacts = [...s.intelligence.followUpContacts.filter(id => id !== a.contactId), ...(a.enabled ? [a.contactId] : [])];
      if (a.enabled) s.intelligence.followUpConsentAt[a.contactId] = Date.now();
      else delete s.intelligence.followUpConsentAt[a.contactId];
      if (!a.enabled) for (const job of s.followUpDeliveries) if (job.status === 'pending' && s.links.some(l => l.callId === job.callId && l.contactId === a.contactId)) job.status = 'canceled';
      break;
    case 'follow-up-delivery': s.followUpDeliveries = upsert(s.followUpDeliveries, a.delivery, j => j.callId); break;
    case 'learn-call': learnCall(s, a); captureWorkCall(s, a); break;
    default: applyWorkspaceAction(s, a); break;
  }
  return WorkflowSchema.parse(s);
}
export function mergeWorkflow(current: WorkflowState, incoming: WorkflowState): WorkflowState {
  const contactIds = new Map(incoming.contacts.map(c => [c.id, current.contacts.find(x => x.id === c.id || (!!c.email && x.email.toLowerCase() === c.email.toLowerCase()))?.id || c.id]));
  const remap = <T extends { contactId: string | null }>(v: T): T => ({ ...v, contactId: v.contactId ? contactIds.get(v.contactId) || v.contactId : null });
  const merge = <T>(a: T[], b: T[], key: (v: T) => string) => [...a, ...b.filter(v => !a.some(x => key(x) === key(v)))];
  return WorkflowSchema.parse({ ...current,
    contacts: merge(current.contacts, incoming.contacts.map(c => ({ ...c, id: contactIds.get(c.id)! })), c => c.id), meetings: merge(current.meetings, incoming.meetings, m => m.id).slice(0, 100),
    mappings: merge(current.mappings, incoming.mappings, m => m.eventType), links: merge(current.links, incoming.links.map(remap), l => l.callId),
    tasks: merge(current.tasks, incoming.tasks.map(remap), t => t.id), followUps: merge(current.followUps, incoming.followUps, f => f.callId), bookingUrl: current.bookingUrl || incoming.bookingUrl,
    intelligence: {
      ...current.intelligence,
      forgotten: [...new Set([...current.intelligence.forgotten, ...incoming.intelligence.forgotten])],
      profileGuards: { ...incoming.intelligence.profileGuards, ...current.intelligence.profileGuards },
      intakeExclusions: Object.fromEntries([...new Set([...Object.keys(current.intelligence.intakeExclusions), ...Object.keys(incoming.intelligence.intakeExclusions)])].map(id => [id, mergeExclusions(current.intelligence.intakeExclusions[id] ?? [], incoming.intelligence.intakeExclusions[id] ?? [])])),
      facts: merge(current.intelligence.facts, incoming.intelligence.facts.map(f => ({ ...remap(f), status: 'proposed' as const, contextAllowed: false })), f => f.id).filter(f => !current.intelligence.forgotten.includes(f.id) && !incoming.intelligence.forgotten.includes(f.id)),
      policies: merge(current.intelligence.policies, incoming.intelligence.policies.map(p => ({ ...remap(p), active: false })), p => p.id),
    },
    // Imported backups must never replay outgoing messages or enable automatic sending.
    followUpDeliveries: current.followUpDeliveries,
    workspace: mergeWorkspace(current.workspace, incoming.workspace, contactIds),
  });
}
/** Accepted tasks remain independent work; remove the deleted call's draft and historical references. */
export function forgetWorkflowCall(state: WorkflowState, callId: string): WorkflowState {
  state = { ...state, workspace: { ...state.workspace } };
  invalidateWorkEvidence(state.workspace, 'call:' + callId, true);
  state = { ...state, followUpDeliveries: state.followUpDeliveries.filter(j => j.callId !== callId) };
  return { ...state, intelligence: { ...state.intelligence, facts: state.intelligence.facts.filter(f => f.callId !== callId) }, links: state.links.filter(l => l.callId !== callId), followUps: state.followUps.filter(f => f.callId !== callId), tasks: state.tasks.map(t => t.callId === callId ? { ...t, callId: null, source: '' } : t) };
}
export function matchProfile(s: WorkflowState, m: Meeting, contact: Contact | undefined, profiles: Profile[]): string {
  const mapped = s.mappings.find(x => x.eventType === m.eventType);
  const selected = mapped ? mapped.profileId : contact?.profileId;
  return profiles.some(p => p.id === selected) ? selected! : '';
}
export interface PreparedMeeting { meetingId: string | null; contactId: string | null; profileId: string; counterpart: string; context: string }
export function prepareMeeting(s: WorkflowState, m: Meeting, profiles: Profile[], calls: CallDetail[], contactId?: string): PreparedMeeting {
  const contact = contactId ? s.contacts.find(c => c.id === contactId) : s.contacts.find(c => m.attendees.some(a => a.email.toLowerCase() === c.email.toLowerCase()));
  const linked = new Set(s.links.filter(l => !!contact && l.contactId === contact.id).map(l => l.callId));
  const history = calls.filter(c => linked.has(c.id)).sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
  const open = s.tasks.filter(t => !t.done && !!contact && t.contactId === contact.id);
  const context = [
    `Scheduled meeting: ${m.title}`, `When: ${new Date(m.startsAt).toISOString()}`,
    professionalContext(s, contact?.email || contact?.name || '', matchProfile(s, m, contact, profiles) || null, 2000),
    contact ? `Contact: ${contact.name}${contact.company ? ` (${contact.company})` : ''}\n${contact.notes}` : '',
    ...m.attendees.map(a => `${a.name} <${a.email}>\n${a.answers.map(q => `${q.question}: ${q.answer}`).join('\n')}`),
    ...history.map(c => `Previous call: ${c.title}\n${c.summary?.summary || c.notes?.summary || ''}\nDecisions: ${(c.summary?.decisions || c.notes?.decisions || []).join('; ')}`),
    open.length ? `Outstanding tasks:\n${open.map(t => `${t.owner}: ${t.title}${t.due ? ` (due ${t.due})` : ''}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n').slice(0, 5500);
  return { meetingId: m.id, contactId: contact?.id ?? null, profileId: matchProfile(s, m, contact, profiles), counterpart: contact?.email || contact?.name || m.attendees[0]?.email || '', context };
}
export function followUpText(draft: FollowUp): string { return `${draft.body.trim()}${draft.bookingUrl ? `\n\nBook our next meeting: ${draft.bookingUrl}` : ''}`; }
export function mailtoDraft(draft: FollowUp): string {
  FollowUpSchema.parse(draft);
  if (!draft.reviewed) throw Error('Review this draft before opening your email app.');
  if (/[\r\n]/.test(draft.subject)) throw Error('The email subject must be one line.');
  const url = `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(followUpText(draft))}`;
  if (url.length > 8000) throw Error('This draft is too long for an email link. Copy it into your email app instead.');
  return url;
}
