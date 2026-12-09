/** Device-local intake policy. Models supply suggestions; these transitions control eligibility and effort. */
import { z } from 'zod';
import type { Mode } from './modes';

export const INTAKE_VERSION = 1;
export const INTAKE_LIMITS = { prompts: 3, sources: 100, candidates: 100, textChars: 200_000, contextChars: 60_000, draftChars: 200_000, history: 5, storedBytes: 28 * 1024 * 1024, organizedChars: 120_000 } as const;
/** Size of one lossless text section. Shared by capture, review saving and context selection. */
export const INTAKE_SECTION_CHARS = 12_000;
const id = z.string().min(1).max(300);
const stamp = z.number().finite().nonnegative();

export const UsePolicy = z.object({
  processing: z.enum(['allowed', 'local-only']).default('allowed'),
  context: z.boolean().default(true),
  learning: z.boolean().default(true),
});
export type UsePolicy = z.infer<typeof UsePolicy>;
export const defaultUsePolicy = (): UsePolicy => UsePolicy.parse({});

export const IntakeSource = z.object({
  id, profileId: id,
  kind: z.enum(['text', 'pdf', 'image']),
  title: z.string().min(1).max(200),
  content: z.string().max(14_000_000),
  mediaType: z.string().max(100).optional(),
  policy: UsePolicy,
  revision: z.number().int().positive(),
  createdAt: stamp, updatedAt: stamp,
  active: z.boolean().default(true),
  /** 'review' is user-accepted organized text. It replaces earlier reviews and covers its parents in call context. */
  origin: z.enum(['typed', 'document', 'library', 'connected', 'legacy', 'answer', 'voice', 'review']).default('typed'),
  restored: z.boolean().default(false),
  referenceId: z.string().max(300).optional(),
  parentIds: z.array(id).max(100).default([]),
  reintroduced: z.boolean().default(false),
  reintroducedAt: stamp.default(0),
  parentRevisions: z.record(id, z.number().int().positive()).default({}),
  outdated: z.boolean().default(false),
  sectionIndex: z.number().int().nonnegative().default(0),
  contentFingerprint: z.string().max(100).optional(),
  history: z.array(z.object({ revision: z.number().int(), content: z.string().max(200_000), at: stamp })).max(5).default([]),
});
export type IntakeSource = z.infer<typeof IntakeSource>;

export const QuestionDisposition = z.enum(['open', 'answered', 'unknown', 'irrelevant', 'later', 'dismissed']);
export const IntakeQuestion = z.object({
  key: id, prompt: z.string().min(1).max(600),
  disposition: QuestionDisposition.default('open'),
  answer: z.string().max(10_000).default(''),
  answerRevision: z.number().int().nonnegative().default(0),
  answerSourceId: id.optional(),
  shown: z.boolean().default(false),
});
export type IntakeQuestion = z.infer<typeof IntakeQuestion>;
export const IntakeJob = z.object({ id, revision: z.number().int().nonnegative(), startedAt: stamp, state: z.enum(['running', 'applied', 'failed', 'outcome-unknown']), error: z.string().max(1000).default('') });
const Exclusion = z.object({ key: id, sourceIds: z.array(id).max(100), fingerprints: z.array(z.string().max(100)).max(100).default([]), at: stamp });
export const IntakeSession = z.object({
  version: z.literal(INTAKE_VERSION), profileId: id,
  revision: z.number().int().nonnegative().default(0),
  sessionId: id,
  finished: z.boolean().default(false),
  draft: z.string().max(INTAKE_LIMITS.draftChars).default(''),
  draftRevision: z.number().int().nonnegative().default(0),
  capturePolicy: UsePolicy.default(defaultUsePolicy),
  memoryOmitted: z.number().int().nonnegative().default(0),
  questions: z.array(IntakeQuestion).max(INTAKE_LIMITS.candidates).default([]),
  activeQuestion: z.string().nullable().default(null),
  asked: z.array(id).max(INTAKE_LIMITS.prompts).default([]),
  operations: z.array(id).max(500).default([]),
  job: IntakeJob.nullable().default(null),
  quarantined: z.boolean().default(false),
  /** Set only by a genuine withdrawal (forget, stricter policy, imported exclusion). Earlier call history then stops being used. */
  historyRestricted: z.boolean().default(false),
  historyCutoffAt: stamp.default(0),
  organized: z.string().max(INTAKE_LIMITS.organizedChars).default(''),
  /** The organized result was longer than can be stored; its end was not kept. */
  organizedTruncated: z.boolean().default(false),
  gaps: z.array(z.string().max(600)).max(6).default([]),
  reviewDraft: z.string().max(INTAKE_LIMITS.organizedChars).nullable().default(null),
  reviewRevision: z.number().int().nonnegative().default(0),
  reviewSourceRevision: z.number().int().nonnegative().default(0),
  organizedParents: z.record(id, z.number().int().positive()).default({}),
  reviewParents: z.record(id, z.number().int().positive()).default({}),
  organizedSourceRevision: z.number().int().nonnegative().default(0),
  conflicts: z.array(z.string().max(1000)).max(100).default([]),
  exclusions: z.array(Exclusion).max(5000).default([]),
});
export type IntakeSession = z.infer<typeof IntakeSession>;
export const IntakeBundle = z.object({ session: IntakeSession, sources: z.array(IntakeSource).max(INTAKE_LIMITS.sources) });
export type IntakeBundle = z.infer<typeof IntakeBundle>;

export const IntakeAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('initialize') }),
  z.object({ type: z.literal('draft'), text: z.string().max(INTAKE_LIMITS.draftChars), expectedRevision: z.number().int().nonnegative() }),
  z.object({ type: z.literal('capture-policy'), policy: UsePolicy }),
  z.object({ type: z.literal('review-draft'), text: z.string().max(INTAKE_LIMITS.organizedChars), expectedRevision: z.number().int().nonnegative() }),
  z.object({ type: z.literal('review-use-latest'), expectedRevision: z.number().int().nonnegative() }),
  z.object({ type: z.literal('save-review'), operationId: id, expectedRevision: z.number().int().nonnegative(), expectedReviewRevision: z.number().int().nonnegative(), policy: UsePolicy, acknowledgeChanges: z.boolean().default(false) }),
  z.object({ type: z.literal('capture'), operationId: id, sources: z.array(IntakeSource).min(1).max(50), clearDraftRevision: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal('claim'), key: id, prompt: z.string().min(1).max(600) }),
  z.object({ type: z.literal('reopen-question'), key: id }),
  z.object({ type: z.literal('respond'), key: id, disposition: QuestionDisposition.exclude(['open']), answer: z.string().max(10_000).default(''), policy: UsePolicy.optional() }),
  z.object({ type: z.literal('question-draft'), key: id, sessionId: id, text: z.string().max(10_000), expectedRevision: z.number().int().nonnegative() }),
  z.object({ type: z.literal('finish') }),
  z.object({ type: z.literal('improve'), sessionId: id }),
  z.object({ type: z.literal('policy'), sourceId: id, policy: UsePolicy }),
  z.object({ type: z.literal('remove-source'), sourceId: id }),
  z.object({ type: z.literal('edit-source'), sourceId: id, content: z.string().trim().min(1).max(INTAKE_LIMITS.textChars), expectedRevision: z.number().int().positive(), keepReference: z.boolean().optional() }),
  z.object({ type: z.literal('clear-history'), sourceId: id }),
  z.object({ type: z.literal('forget'), key: id, sourceIds: z.array(id).max(100), fingerprints: z.array(z.string().max(100)).max(100).optional() }),
  /** One transaction for an exclusions file. Original exclusion times are kept, so deliberate reintroductions stay valid. */
  z.object({ type: z.literal('import-exclusions'), exclusions: z.array(Exclusion).max(5000) }),
  z.object({ type: z.literal('allow-history') }),
  z.object({ type: z.literal('activate'), sourceIds: z.array(id).max(100).optional() }),
  z.object({ type: z.literal('reintroduce'), sourceId: id }),
  z.object({ type: z.literal('start-job'), id, revision: z.number().int().nonnegative() }),
  z.object({ type: z.literal('end-job'), id, revision: z.number().int().nonnegative(), state: z.enum(['applied', 'failed', 'outcome-unknown']), error: z.string().max(1000).default(''), result: z.object({ brain: z.string().max(INTAKE_LIMITS.organizedChars), gaps: z.array(z.string().max(600)).max(6), conflicts: z.array(z.string().max(1000)).max(100), truncated: z.boolean().optional() }).optional() }),
]);
export type IntakeAction = z.infer<typeof IntakeAction>;
/** What callers may pass: fields with defaults are optional. */
export type IntakeActionInput = z.input<typeof IntakeAction>;

/** Actions that change only the session record; hosts write the session and skip source rewrites and memory reconciliation. */
export const SESSION_WRITE_ACTIONS: readonly IntakeAction['type'][] = ['draft', 'capture-policy', 'review-draft', 'review-use-latest', 'question-draft', 'claim', 'start-job', 'end-job', 'finish', 'improve'];
/** Session-only actions whose transition does not read sources, so hosts can skip loading and validating them. */
export const SOURCELESS_ACTIONS: readonly IntakeAction['type'][] = SESSION_WRITE_ACTIONS.filter(type => type !== 'end-job');
export const writesSessionOnly = (action: Pick<IntakeAction, 'type'>) => SESSION_WRITE_ACTIONS.includes(action.type);
export const needsNoSources = (action: Pick<IntakeAction, 'type'>) => SOURCELESS_ACTIONS.includes(action.type);

export function newIntake(profileId: string, sessionId: string = crypto.randomUUID()): IntakeBundle {
  return IntakeBundle.parse({ session: { version: INTAKE_VERSION, profileId, sessionId }, sources: [] });
}

/** Accepted organized text, including summaries saved before the 'review' origin existed. */
export const isReview = (v: Pick<IntakeSource, 'origin' | 'parentIds'>) => v.origin === 'review' || (v.origin === 'document' && v.parentIds.length > 0);

// ---------- Question identity ----------

const TOPICS: [RegExp, string][] = [
  [/\b(salary|salaries|compensation|pay expectations?)\b/, 'salary'],
  [/\b(notice period|availability|available|start date)\b/, 'availability'],
  [/\b(rates?|prices?|pricing|priced|costs?|budgets?|fees?|quotes?)\b/, 'pricing'],
  [/\b(deadlines?|due dates?|timelines?|milestones?)\b/, 'timeline'],
  [/\b(approve[sd]?|approvals?|decision makers?)\b/, 'approval'],
  [/\b(experience|background|cv|resume)\b/, 'background'],
  [/\b(scope|deliverables?)\b/, 'scope'],
  [/\b(avoid\w*|promis\w*|boundar\w*)\b/, 'boundaries'],
  [/\b(achiev\w*|goals?|decisions?|next steps?)\b/, 'goal'],
  [/\b(roles?|clients?|offers?|offering|sell\w*)\b/, 'role'],
  [/\b(projects?|results?|examples?|proof|progress|blockers?)\b/, 'proof'],
];
const STOPWORDS = new Set(['what', 'which', 'when', 'where', 'who', 'whom', 'whose', 'why', 'how', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'you', 'your', 'yours', 'the', 'a', 'an', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'with', 'this', 'that', 'there', 'any', 'anything', 'should', 'would', 'could', 'can', 'have', 'has', 'about', 'want', 'need', 'know', 'tell', 'me', 'it', 'be']);
/** Structured keys produced by questionKey (topic@entity, other:words) pass through unchanged, so claims are idempotent. */
export const isQuestionKey = (value: string) => /[:@]/.test(value) && /^[\p{Ll}\p{Lo}\p{N}_:+@-]+$/u.test(value);
/**
 * Known topics stop common paraphrases from reopening a question. Named entities (capitalized words after the first)
 * keep one client's deadline separate from another's. Unknown topics get a key from their significant words.
 */
export function questionKey(prompt: string): string {
  if (isQuestionKey(prompt)) return prompt;
  const original = prompt.normalize('NFKC');
  const text = original.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const words = original.split(/\s+/).slice(1).map(w => w.replace(/['’]s$/u, '').replace(/[^\p{L}\p{N}-]/gu, ''));
  const entities = [...new Set(words.filter(w => /^\p{Lu}/u.test(w) && w.length > 1 && w !== 'I').map(w => w.toLowerCase()))].sort().slice(0, 3);
  const topic = TOPICS.find(([pattern]) => pattern.test(text))?.[1]
    ?? (/^[\p{L}\p{N}]{1,32}$/u.test(text) ? text : null)
    ?? `other:${[...new Set(text.split(' ').filter(w => w.length > 2 && !STOPWORDS.has(w)))].sort().slice(0, 4).join('+') || 'details'}`;
  return (entities.length ? `${topic}@${entities.join('+')}` : topic).slice(0, 300);
}
export function questionCandidates(mode: Mode): { key: string; prompt: string }[] {
  const prompts: Record<Mode, string[]> = {
    client: ['What do you do for this client?', 'What is agreed, and what should you avoid promising?', 'Is there a deadline or approval that matters for this call?'],
    interview: ['What experience should the interviewer know about?', 'Which role are you preparing for?', 'What is one project or result you want to discuss?'],
    job: ['What is your role and current project?', 'What progress or blockers should this meeting cover?', 'What decision or next step do you need?'],
    sales: ['What do you offer and who is it for?', 'What price, scope or limits are already agreed?', 'What result or example can you support with evidence?'],
    custom: ['What should the assistant know for this conversation?', 'What do you want to achieve?', 'Is there anything you should avoid promising?'],
  };
  return prompts[mode].map(prompt => ({ key: questionKey(prompt), prompt }));
}

// ---------- Transitions ----------

export function transitionIntake(previous: IntakeBundle, raw: IntakeActionInput, now = Date.now()): IntakeBundle {
  const b = IntakeBundle.parse(previous), a = IntakeAction.parse(raw), s = b.session;
  // Old summaries lack proof of which source revision they used; retain them for review, not call context.
  for (const item of b.sources) {
    if (item.parentIds.length && !Object.keys(item.parentRevisions).length) {
      item.outdated = true;
      item.parentRevisions = Object.fromEntries(item.parentIds.flatMap(pid => { const p = b.sources.find(v => v.id === pid); return p ? [[pid, p.revision]] : []; }));
    }
  }
  /** A genuine withdrawal: earlier call history may contain the withdrawn information. Edits, removals and corrections are not. */
  let withdrew = false;
  const bump = () => {
    s.revision++; s.gaps = [];
    if (s.job?.state === 'running') s.job = { ...s.job, state: 'outcome-unknown', error: 'Inputs changed during processing. The earlier result will not be applied.' };
  };
  const source = (key: string) => { const v = b.sources.find(x => x.id === key); if (!v) throw Error('This source no longer exists.'); return v; };
  const tightens = (before: UsePolicy, after: UsePolicy) => (before.processing === 'allowed' && after.processing === 'local-only') || (before.context && !after.context);

  switch (a.type) {
    case 'initialize': break;
    case 'draft':
      if (a.expectedRevision !== s.draftRevision) throw Error('This draft changed in another window. Reload it before saving.');
      s.draft = a.text; s.draftRevision++; break;
    case 'capture-policy': s.capturePolicy = a.policy; break;
    case 'review-draft':
      if (a.expectedRevision !== s.reviewRevision) throw Error('This review changed in another window. Copy your text before reopening it.');
      if (s.reviewDraft === null) s.reviewParents = { ...s.organizedParents };
      s.reviewDraft = a.text; s.reviewRevision++; break;
    case 'review-use-latest':
      if (a.expectedRevision !== s.reviewRevision) throw Error('This review changed. Your edits are still saved.');
      s.reviewDraft = null; s.reviewParents = { ...s.organizedParents }; s.reviewSourceRevision = s.organizedSourceRevision; s.reviewRevision++; break;
    case 'save-review': {
      if (s.operations.includes(a.operationId)) return b;
      if (s.quarantined || s.revision !== a.expectedRevision || s.reviewRevision !== a.expectedReviewRevision) throw Error('This review or its sources changed. Your draft is preserved; reopen the current version.');
      if (s.reviewSourceRevision !== s.revision && !a.acknowledgeChanges) throw Error('Sources changed after this review was created. Review the changes before saving it for calls.');
      const text = s.reviewDraft ?? s.organized;
      if (!text.trim()) throw Error('Enter reviewed information first.');
      const allowed = eligibleSources(b).filter(v => !isReview(v));
      const recorded = Object.keys(Object.keys(s.reviewParents).length ? s.reviewParents : s.organizedParents);
      // Earlier reviews were organize input, not evidence. Their own parents are already among the primary sources.
      const parentIds = recorded.filter(pid => { const p = b.sources.find(v => v.id === pid); return !p || !isReview(p); });
      if (parentIds.some(pid => !allowed.some(p => p.id === pid))) throw Error('An original source is private, removed or awaiting review. Your draft is retained locally. Organize permitted sources again before using this text in calls.');
      const parents = parentIds.length ? allowed.filter(p => parentIds.includes(p.id)) : allowed;
      // Derived text never loosens its evidence: learning stays off when any parent disallows it.
      const policy = { ...a.policy, learning: a.policy.learning && parents.every(p => p.policy.learning) };
      const sections = splitIntakeText(text).map((content, index) => IntakeSource.parse({
        id: `${a.operationId}:${index}`, profileId: s.profileId, kind: 'text', title: `Reviewed information ${index + 1}`, content, sectionIndex: index,
        policy, revision: 1, createdAt: now, updatedAt: now, origin: 'review',
        parentIds: parents.map(p => p.id), parentRevisions: Object.fromEntries(parents.map(p => [p.id, p.revision])),
      }));
      const next = transitionIntake(b, { type: 'capture', operationId: a.operationId, sources: sections }, now);
      // The newly accepted review replaces every earlier one, so summaries never pile up or depend on each other.
      const kept = new Set(sections.map(v => v.id));
      next.sources = next.sources.filter(v => kept.has(v.id) || !isReview(v));
      Object.assign(next.session, { organized: '', organizedTruncated: false, reviewDraft: null, conflicts: [], organizedParents: {}, reviewParents: {} });
      next.session.reviewRevision++;
      return checkStoredSize(IntakeBundle.parse(next));
    }
    case 'capture':
      if (s.operations.includes(a.operationId)) return b;
      if (s.operations.length >= 500) throw Error('This profile has reached its saved-operation limit. Export a backup before creating another profile.');
      for (const item of a.sources) {
        if (item.profileId !== s.profileId) throw Error('A source belongs to a different profile.');
        if (item.kind === 'text' && item.content.length > INTAKE_LIMITS.textChars) throw Error('This text is too long. Split it into smaller sources.');
        if (b.sources.some(v => v.id === item.id)) continue;
        item.contentFingerprint = sourceFingerprint(item.content, item.kind !== 'text');
        const identical = item.origin === 'review' ? undefined : b.sources.find(v => v.active && !isReview(v) && v.kind === item.kind && currentFingerprint(v) === item.contentFingerprint && v.referenceId === item.referenceId && !s.exclusions.some(e => e.sourceIds.includes(v.id)));
        if (identical) {
          // Repeated imports do not multiply memory. A duplicate cannot silently weaken an existing restriction.
          const merged: UsePolicy = { processing: identical.policy.processing === 'local-only' || item.policy.processing === 'local-only' ? 'local-only' : 'allowed', context: identical.policy.context && item.policy.context, learning: identical.policy.learning && item.policy.learning };
          if (tightens(identical.policy, merged)) withdrew = true;
          identical.policy = merged;
          continue;
        }
        if (b.sources.length >= INTAKE_LIMITS.sources) throw Error('This profile has reached its source limit. Remove unneeded sources after saving a backup.');
        if (!item.content.trim()) throw Error('A source is empty.');
        if (item.parentIds.some(pid => !b.sources.some(v => v.id === pid))) throw Error('A derived source references missing evidence.');
        if (item.parentIds.length && !Object.keys(item.parentRevisions).length) item.parentRevisions = Object.fromEntries(item.parentIds.map(pid => [pid, source(pid).revision]));
        if (s.exclusions.some(e => e.sourceIds.includes(item.id))) item.policy.context = false;
        // Only content that was actually excluded before needs deliberate reintroduction.
        if (matchingExclusions(s.exclusions, item).length) item.restored = true;
        b.sources.push(item);
      }
      s.operations.push(a.operationId);
      if (a.clearDraftRevision !== undefined) {
        if (a.clearDraftRevision !== s.draftRevision) throw Error('This draft changed in another window. Your text was preserved.');
        s.draft = ''; s.draftRevision++;
      }
      bump(); break;
    case 'claim': {
      const key = questionKey(a.key);
      const existing = s.questions.find(q => q.key === key);
      if (existing?.disposition !== undefined && existing.disposition !== 'open') return b;
      if (s.finished || s.quarantined) return b;
      if (s.activeQuestion && s.activeQuestion !== key) return b;
      if (!s.asked.includes(key) && s.asked.length >= INTAKE_LIMITS.prompts) return b;
      if (!existing) {
        if (s.questions.length >= INTAKE_LIMITS.candidates) return b;
        s.questions.push(IntakeQuestion.parse({ key, prompt: a.prompt, shown: true }));
      } else { existing.shown = true; existing.prompt = a.prompt; }
      if (!s.asked.includes(key)) s.asked.push(key);
      s.activeQuestion = key; break;
    }
    case 'reopen-question': {
      const q = s.questions.find(q => q.key === a.key);
      if (!q || s.quarantined || s.finished || s.activeQuestion || s.asked.length >= INTAKE_LIMITS.prompts) throw Error('Start an optional improvement session before updating an earlier answer.');
      q.disposition = 'open'; q.shown = true;
      if (!s.asked.includes(q.key)) s.asked.push(q.key);
      s.activeQuestion = q.key; break;
    }
    case 'respond': {
      const q = s.questions.find(q => q.key === a.key);
      if (!q || s.activeQuestion !== q.key || s.finished) throw Error('This question is no longer active.');
      if (a.disposition === 'answered' && !a.answer.trim()) throw Error('Enter an answer or choose Unknown or Later.');
      q.disposition = a.disposition; q.answer = a.answer.trim(); s.activeQuestion = null;
      if (a.disposition === 'answered') {
        if (b.sources.length >= INTAKE_LIMITS.sources) throw Error('This profile has reached its source limit.');
        // Every saved answer gets its own ID, so re-saving the same text never disables the only copy.
        let answerId = `answer:${s.sessionId}:${q.key}:${q.answerRevision}`;
        if (b.sources.some(v => v.id === answerId)) answerId = `${answerId}:${now}`;
        const earlier = b.sources.find(v => v.id === q.answerSourceId);
        if (earlier && earlier.id !== answerId) { earlier.policy.context = false; earlier.revision++; earlier.updatedAt = now; }
        b.sources.push(IntakeSource.parse({ id: answerId, profileId: s.profileId, kind: 'text', title: q.prompt.slice(0, 200), content: a.answer.trim(), policy: a.policy ?? defaultUsePolicy(), revision: 1, createdAt: now, updatedAt: now, origin: 'answer' }));
        q.answerSourceId = answerId; q.answerRevision++;
        bump();
      }
      if (s.asked.length >= INTAKE_LIMITS.prompts) s.finished = true;
      break;
    }
    case 'question-draft': {
      const q = s.questions.find(q => q.key === a.key);
      if (!q || s.activeQuestion !== q.key || s.sessionId !== a.sessionId || q.answerRevision !== a.expectedRevision || s.finished) throw Error('This answer changed in another window. Your unsaved text is still available here.');
      q.answer = a.text; q.answerRevision++; break;
    }
    case 'finish': s.finished = true; s.activeQuestion = null; break;
    case 'improve':
      if (s.quarantined) throw Error('Review and activate restored memory first.');
      s.sessionId = a.sessionId; s.finished = false; s.activeQuestion = null; s.asked = []; break;
    case 'policy': {
      const item = source(a.sourceId);
      if (tightens(item.policy, a.policy)) withdrew = true;
      item.policy = a.policy; item.revision++; item.updatedAt = now;
      bump(); break;
    }
    case 'edit-source': {
      const item = source(a.sourceId);
      if (item.kind !== 'text') throw Error('Replace a document with a new source instead of editing its binary content.');
      if (item.revision !== a.expectedRevision) throw Error('This source changed. Reopen the current version before saving.');
      item.history = [...item.history, { revision: item.revision, content: item.content, at: item.updatedAt }].slice(-INTAKE_LIMITS.history);
      item.content = a.content; item.contentFingerprint = sourceFingerprint(a.content); item.revision++; item.updatedAt = now;
      if (!a.keepReference) delete item.referenceId;
      bump(); break;
    }
    case 'clear-history': source(a.sourceId).history = []; break;
    case 'remove-source': {
      source(a.sourceId);
      if (!s.exclusions.some(e => e.key === `removed:${a.sourceId}`)) s.exclusions.push({ key: `removed:${a.sourceId}`, sourceIds: [a.sourceId], fingerprints: [], at: now });
      b.sources = b.sources.filter(v => v.id !== a.sourceId);
      bump(); break;
    }
    case 'forget':
      s.exclusions = mergeExclusions(s.exclusions, [{ key: a.key, sourceIds: a.sourceIds, fingerprints: [...new Set([...(a.fingerprints ?? []), ...b.sources.filter(v => a.sourceIds.includes(v.id)).map(currentFingerprint)])], at: now }]);
      for (const item of b.sources) if (a.sourceIds.includes(item.id)) item.policy.context = false;
      withdrew = true; bump(); break;
    case 'import-exclusions': {
      const before = JSON.stringify(s.exclusions);
      s.exclusions = mergeExclusions(s.exclusions, a.exclusions.map(e => ({ ...e, at: Math.min(e.at, now) })));
      // A source the user deliberately reintroduced after an exclusion keeps that choice.
      for (const item of b.sources) if (a.exclusions.some(e => e.sourceIds.includes(item.id) && !(item.reintroduced && item.reintroducedAt > e.at))) item.policy.context = false;
      if (JSON.stringify(s.exclusions) !== before) { withdrew = true; bump(); }
      break;
    }
    case 'allow-history': s.historyRestricted = false; break;
    case 'activate':
      // Lifting a restore review must not end the user's current question or session.
      s.quarantined = false;
      for (const v of b.sources) if (!a.sourceIds || a.sourceIds.includes(v.id)) v.restored = false;
      bump(); break;
    case 'reintroduce': {
      const item = source(a.sourceId);
      item.restored = false; item.reintroduced = true; item.reintroducedAt = Math.max(now, ...s.exclusions.map(v => v.at + 1)); item.policy.context = true; item.active = true;
      bump(); break;
    }
    case 'start-job':
      if (s.quarantined) throw Error('Activate restored sources before processing.');
      if (s.job?.state === 'running' && now - s.job.startedAt < 390_000) throw Error('Organization is already running.');
      if (s.revision !== a.revision) throw Error('Inputs changed. Review them before processing.');
      s.job = { id: a.id, revision: a.revision, state: 'running', startedAt: now, error: '' }; break;
    case 'end-job':
      if (s.job?.id !== a.id) throw Error('This processing job was replaced.');
      if (s.revision !== a.revision) throw Error('Sources or privacy choices changed. Your edits were preserved; the old result was not applied.');
      if (a.result && a.state === 'applied') {
        // The current review was organize input (as the existing knowledge), so lineage points at primary sources only.
        const parents = Object.fromEntries(eligibleSources(b).filter(v => !isReview(v)).map(v => [v.id, v.revision]));
        if (s.reviewDraft === null || s.reviewDraft === s.organized) { s.reviewDraft = null; s.reviewParents = parents; s.reviewSourceRevision = s.revision; }
        s.organizedParents = parents; s.organizedSourceRevision = s.revision; s.organized = a.result.brain; s.organizedTruncated = a.result.truncated ?? false;
        s.reviewRevision++; s.gaps = a.result.gaps; s.conflicts = a.result.conflicts;
      }
      s.job = { ...s.job, state: a.state, error: a.error }; break;
  }
  const validated = IntakeBundle.parse(b);
  if (withdrew) { validated.session.historyRestricted = true; validated.session.historyCutoffAt = now; }
  return checkStoredSize(validated);
}

function checkStoredSize(b: IntakeBundle): IntakeBundle {
  if (new TextEncoder().encode(JSON.stringify(b.sources)).length > INTAKE_LIMITS.storedBytes) throw Error('This profile exceeds its 28 MB local source-and-version limit. Your earlier data is intact. Remove unneeded sources or revisions after saving a copy.');
  return b;
}

// ---------- Fingerprints and exclusions ----------

/**
 * Non-secret content identity for repeat suppression; not an encryption or secrecy mechanism.
 * v2 ignores case and whitespace only, so "10.00" and "1,000" stay distinct. v1 (punctuation-blind) is still
 * matched for exclusions recorded before v2.
 */
export function sourceFingerprint(text: string, binary = false): string {
  if (binary) return hashText('binary-v1', text);
  return hashText('v2', text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ').trim());
}
function legacyFingerprint(text: string): string {
  return hashText('v1', text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));
}
function hashText(prefix: string, normalized: string): string {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < normalized.length; i++) { a = Math.imul(a ^ normalized.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ normalized.charCodeAt(i); }
  return `${prefix}:${normalized.length}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
}
const legacyCache = new Map<string, string>();
/** The fingerprints a source can match: its current one, plus v1 for text when older exclusions exist. */
function fingerprintsOf(v: IntakeSource, needLegacy: boolean): string[] {
  const current = currentFingerprint(v);
  if (!needLegacy || v.kind !== 'text') return [current];
  const key = `${v.id}:${v.revision}:${v.content.length}`;
  let legacy = legacyCache.get(key);
  if (!legacy) {
    legacy = legacyFingerprint(v.content);
    if (legacyCache.size > 2000) legacyCache.clear();
    legacyCache.set(key, legacy);
  }
  return [current, legacy];
}
function currentFingerprint(v: IntakeSource): string {
  const expected = v.kind === 'text' ? 'v2:' : 'binary-v1:';
  return v.contentFingerprint?.startsWith(expected) ? v.contentFingerprint : sourceFingerprint(v.content, v.kind !== 'text');
}
function matchingExclusions(exclusions: IntakeSession['exclusions'], v: IntakeSource): IntakeSession['exclusions'] {
  const needLegacy = exclusions.some(e => e.fingerprints.some(f => f.startsWith('v1:')));
  const prints = fingerprintsOf(v, needLegacy);
  return exclusions.filter(e => e.sourceIds.includes(v.id) || e.fingerprints.some(f => prints.includes(f)));
}
/** Withdrawn by the user: local-only, excluded from context, or forgotten without a later reintroduction. */
export function isWithdrawn(b: IntakeBundle, v: IntakeSource): boolean {
  if (v.policy.processing === 'local-only' || !v.policy.context) return true;
  const relevant = matchingExclusions(b.session.exclusions, v).filter(e => !e.key.startsWith('removed:'));
  return relevant.length > 0 && !(v.reintroduced && relevant.every(e => v.reintroducedAt > e.at));
}

export function eligibleSources(b: IntakeBundle): IntakeSource[] {
  if (b.session.quarantined) return [];
  const exclusions = b.session.exclusions;
  const needLegacy = exclusions.some(e => e.fingerprints.some(f => f.startsWith('v1:')));
  const excluded = new Set(exclusions.flatMap(e => e.sourceIds));
  const fingerprints = new Set(exclusions.flatMap(e => e.fingerprints));
  const byId = new Map(b.sources.map(v => [v.id, v]));
  const cache = new Map<string, boolean>();
  const allowed = (v: IntakeSource, seen = new Set<string>()): boolean => {
    const cached = cache.get(v.id); if (cached !== undefined) return cached;
    if (seen.has(v.id)) return false;
    const next = new Set(seen); next.add(v.id);
    const prints = fingerprintsOf(v, needLegacy);
    const relevant = exclusions.filter(e => e.sourceIds.includes(v.id) || e.fingerprints.some(f => prints.includes(f)));
    const reintroduced = v.reintroduced && relevant.every(e => v.reintroducedAt > e.at);
    // Derived text without pinned parent revisions cannot prove it is current (also covers bundles read without a transition).
    const unversioned = v.parentIds.length > 0 && !Object.keys(v.parentRevisions).length;
    const result = v.active && !v.restored && !v.outdated && !unversioned && v.policy.processing === 'allowed' && v.policy.context
      && (reintroduced || (!excluded.has(v.id) && !prints.some(f => fingerprints.has(f))))
      && v.parentIds.every(pid => { const p = byId.get(pid); return !!p && (v.parentRevisions[pid] === undefined || v.parentRevisions[pid] === p.revision) && allowed(p, next); });
    cache.set(v.id, result); return result;
  };
  return b.sources.filter(v => allowed(v));
}

// ---------- Context selection ----------

export interface SelectedIntakeContext { text: string; included: { id: string; title: string }[]; omitted: { id: string; title: string; reason: string }[]; revision: number }
export const OMISSION = {
  restore: 'Awaiting restore review',
  outdated: 'Original information changed or is unavailable',
  policy: 'Excluded by source or memory policy',
  document: 'Document extraction needs review',
  covered: 'Covered by your reviewed text',
  partial: 'Partly included: the rest does not fit this request.',
  budget: 'Does not fit this request. No claim should be made from the omitted source.',
} as const;

/** Lossless sections fit normal call budgets; never discard an arbitrary suffix. */
export function splitIntakeText(text: string, size = INTAKE_SECTION_CHARS): string[] {
  const sections: string[] = [];
  for (let offset = 0; offset < text.length;) {
    let end = Math.min(offset + size, text.length);
    if (end < text.length) { const boundary = text.lastIndexOf('\n', end); if (boundary > offset + size / 2) end = boundary + 1; }
    sections.push(text.slice(offset, end)); offset = end;
  }
  return sections;
}

/**
 * Whole blocks, newest first. An accepted review covers its parents, so a correction made while reviewing wins over
 * the original wording. A long source that does not fit contributes its leading whole sections, and the omission is
 * reported, instead of disappearing entirely.
 */
export function selectIntakeContext(b: IntakeBundle, limit = INTAKE_LIMITS.contextChars): SelectedIntakeContext {
  let text = ''; const included: SelectedIntakeContext['included'] = [], omitted: SelectedIntakeContext['omitted'] = [];
  const eligible = eligibleSources(b), allowed = new Set(eligible.map(v => v.id));
  const covered = new Set(eligible.filter(isReview).flatMap(v => v.parentIds));
  const header = (v: IntakeSource, part = '') => `\n\nSOURCE ${JSON.stringify(v.title)} [${v.id}, revision ${v.revision}${part}; ${v.origin === 'review' ? 'reviewed by the user' : 'source-backed, not individually confirmed'}]\n`;
  for (const v of [...b.sources].sort((a, z) => Number(isReview(z)) - Number(isReview(a)) || z.updatedAt - a.updatedAt || z.revision - a.revision || a.sectionIndex - z.sectionIndex)) {
    const meta = { id: v.id, title: v.title };
    if (!allowed.has(v.id)) { omitted.push({ ...meta, reason: b.session.quarantined || v.restored ? OMISSION.restore : v.parentIds.length || v.outdated ? OMISSION.outdated : OMISSION.policy }); continue; }
    if (covered.has(v.id)) { omitted.push({ ...meta, reason: OMISSION.covered }); continue; }
    if (v.kind !== 'text') { omitted.push({ ...meta, reason: OMISSION.document }); continue; }
    const content = v.content.trim(), block = header(v) + content;
    if (text.length + block.length <= limit) { text += block; included.push(meta); continue; }
    const sections = content.length > INTAKE_SECTION_CHARS ? splitIntakeText(content) : [];
    let taken = 0, partial = '';
    for (const section of sections) {
      const next = header(v, `, part ${taken + 1} of ${sections.length}`) + section.trim();
      if (text.length + partial.length + next.length > limit) break;
      partial += next; taken++;
    }
    if (taken) { text += partial; included.push(meta); omitted.push({ ...meta, reason: OMISSION.partial }); }
    else omitted.push({ ...meta, reason: OMISSION.budget });
  }
  return { text: text.trim(), included, omitted, revision: b.session.revision };
}

// ---------- Restore, exclusions, migration and copies ----------

/** Thrown when a restored profile cannot take more sources; hosts skip that profile instead of failing the whole restore. */
export class IntakeCapacityError extends Error { constructor() { super('Restored sources do not fit within this profile’s source or storage limit.'); this.name = 'IntakeCapacityError'; } }

export function stageIntake(incoming: IntakeBundle, current?: IntakeBundle): IntakeBundle {
  const b = IntakeBundle.parse(incoming);
  b.sources = b.sources.map(v => ({ ...v, contentFingerprint: sourceFingerprint(v.content, v.kind !== 'text') }));
  const exclusions = mergeExclusions(current?.session.exclusions ?? [], b.session.exclusions);
  if (current) {
    const merged = IntakeBundle.parse(current);
    const known = new Set(merged.session.exclusions.map(e => JSON.stringify(e)));
    const added = exclusions.filter(e => !known.has(JSON.stringify(e)));
    merged.session.exclusions = exclusions;
    // Only exclusions this device did not already know about are a withdrawal that affects earlier call history.
    if (added.length || b.session.historyRestricted) {
      merged.session.historyRestricted = true;
      merged.session.historyCutoffAt = Math.max(merged.session.historyCutoffAt, b.session.historyCutoffAt, ...added.map(e => e.at));
    }
    const additions = b.sources.filter(v => !merged.sources.some(x => x.id === v.id)).map(v => ({ ...v, restored: true }));
    if (merged.sources.length + additions.length > INTAKE_LIMITS.sources) throw new IntakeCapacityError();
    merged.sources.push(...additions);
    merged.session.revision++;
    const result = IntakeBundle.parse(merged);
    if (new TextEncoder().encode(JSON.stringify(result.sources)).length > INTAKE_LIMITS.storedBytes) throw new IntakeCapacityError();
    return result;
  }
  b.sources = b.sources.map(v => ({ ...v, restored: true }));
  b.session = { ...b.session, quarantined: true, finished: true, activeQuestion: null, job: null, exclusions };
  return b;
}
export const ExclusionsFile = z.object({ app: z.literal('clariprompt-exclusions'), version: z.literal(1), exportedAt: stamp, profiles: z.array(z.object({ profileId: id, exclusions: IntakeSession.shape.exclusions })).max(5000) });
export type ExclusionsFile = z.infer<typeof ExclusionsFile>;

export function mergeExclusions(a: IntakeSession['exclusions'], b: IntakeSession['exclusions']): IntakeSession['exclusions'] {
  const result = new Map(a.map(e => [e.key, { ...e }]));
  for (const e of b) {
    const old = result.get(e.key);
    result.set(e.key, old ? { key: e.key, sourceIds: [...new Set([...old.sourceIds, ...e.sourceIds])], fingerprints: [...new Set([...old.fingerprints, ...e.fingerprints])], at: Math.max(old.at, e.at) } : { ...e });
  }
  return IntakeSession.shape.exclusions.parse([...result.values()]);
}

export function legacyIntake(profile: { id: string; brain: string; createdAt: number }, notes: { id: number; kind: 'text' | 'pdf'; title: string; content: string }[]): IntakeBundle {
  const b = newIntake(profile.id);
  const entries = [...(profile.brain.trim() ? [{ id: `legacy-brain:${profile.id}`, kind: 'text' as const, title: 'Previously saved profile', content: profile.brain }] : []), ...notes.map(n => ({ ...n, id: `legacy-note:${profile.id}:${n.id}` }))];
  if (entries.length > INTAKE_LIMITS.sources) throw Error('This older profile exceeds the source limit. Export a backup and reduce its legacy notes before migration. Your original data has not been changed.');
  b.sources = entries.map(v => IntakeSource.parse({ ...v, profileId: profile.id, policy: defaultUsePolicy(), origin: 'legacy', revision: 1, createdAt: profile.createdAt, updatedAt: profile.createdAt }));
  b.session.finished = b.sources.length > 0;
  return b;
}

/** A copy starts without earlier text versions: edited-out wording is not carried into new profiles. */
export function cloneIntake(original: IntakeBundle, profileId: string): IntakeBundle {
  const b = IntakeBundle.parse(original), ids = new Map(b.sources.map(v => [v.id, crypto.randomUUID()]));
  b.session = { ...b.session, profileId, sessionId: crypto.randomUUID(), draft: '', draftRevision: 0, job: null, operations: [], finished: true, activeQuestion: null };
  b.session.questions = b.session.questions.map(q => ({ ...q, ...(q.answerSourceId ? { answerSourceId: ids.get(q.answerSourceId) ?? q.answerSourceId } : {}) }));
  b.session.reviewParents = Object.fromEntries(Object.entries(b.session.reviewParents).map(([pid, revision]) => [ids.get(pid) ?? pid, revision]));
  b.session.organizedParents = Object.fromEntries(Object.entries(b.session.organizedParents).map(([pid, revision]) => [ids.get(pid) ?? pid, revision]));
  b.session.exclusions = b.session.exclusions.map(e => ({ ...e, key: e.key.startsWith('source:') && ids.has(e.key.slice(7)) ? `source:${ids.get(e.key.slice(7))}` : e.key, sourceIds: e.sourceIds.map(v => ids.get(v) ?? v) }));
  b.sources = b.sources.map(v => ({ ...v, id: ids.get(v.id)!, profileId, history: [], parentIds: v.parentIds.map(pid => ids.get(pid) ?? pid), parentRevisions: Object.fromEntries(Object.entries(v.parentRevisions).map(([pid, revision]) => [ids.get(pid) ?? pid, revision])) }));
  return IntakeBundle.parse(b);
}

/** Cheap per-source change signature, so hosts rewrite only the sources a transition actually changed. */
export function sourceSignature(v: IntakeSource): string {
  return [v.revision, v.updatedAt, v.content.length, v.active, v.restored, v.outdated, v.reintroduced, v.reintroducedAt, v.policy.processing, v.policy.context, v.policy.learning, v.contentFingerprint ?? '', v.referenceId ?? '', v.history.length, JSON.stringify(v.parentRevisions)].join('|');
}
export function changedSources(before: IntakeSource[], after: IntakeSource[]): { put: IntakeSource[]; remove: string[] } {
  const old = new Map(before.map(v => [v.id, sourceSignature(v)]));
  const kept = new Set(after.map(v => v.id));
  return { put: after.filter(v => old.get(v.id) !== sourceSignature(v)), remove: before.filter(v => !kept.has(v.id)).map(v => v.id) };
}
