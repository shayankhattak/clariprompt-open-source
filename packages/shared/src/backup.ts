/**
 * The ClariPrompt backup file: profiles, their notes and call history. The browser app and the desktop app
 * write and read the same format, so a backup moves between them.
 */
import { z } from 'zod';
import { ConversationSignalSchema } from './intelligence';
import { WorkflowSchema } from './workflow';
import { IntakeBundle } from './intake';

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const text = z.string().max(200_000);
const id = z.string().min(1).max(200);
const timestamp = z.number().finite().nonnegative();
const strings = z.array(text).max(1000);
const mode = z.enum(['client', 'job', 'interview', 'sales', 'custom']);
const profile = z.object({
  id, name: z.string().min(1).max(1000), mode, brain: z.string().max(2_000_000),
  conflicts: strings, gaps: strings, organizedAt: timestamp.nullable(), createdAt: timestamp,
});
const notes = z.object({
  signals: z.array(ConversationSignalSchema).max(8).optional(),
  summary: text, keyPoints: strings, myActions: strings, othersActions: strings,
  decisions: strings.optional(),
  openQuestions: strings, updatedAt: timestamp,
});
const summary = z.object({
  title: text, summary: text, keyPoints: strings, decisions: strings, myActions: strings,
  othersActions: strings, followUpEmail: text, brainFacts: strings,
  answerReview: z.array(z.object({question:text,howIAnswered:text,verdict:z.enum(['strong','ok','weak']),better:text})).max(1000).optional(),
});
const settings = z.object({
  tier: z.enum(['fast', 'pro']).optional(), proDepth: z.enum(['thorough', 'balanced']).optional(), answerStyle: z.enum(['simple', 'professional']).optional(),
  voiceProfile: z.string().max(6000).optional(), webSearch: z.boolean().optional(),
  liveNotes: z.boolean().optional(), panelMode: z.boolean().optional(), autoSuggest: z.enum(['turn', 'questions', 'off']).optional(),
  language: z.string().max(16).optional(), translateTo: z.string().max(40).optional(), writeIn: z.string().max(40).optional(), uiLanguage: z.string().max(10).optional(), prefetchAnswers: z.boolean().optional(),
});
const schema = z.object({
  app: z.literal('clariprompt'), version: z.union([z.literal(1), z.literal(2)]), exportedAt: timestamp,
  intake: z.array(IntakeBundle).max(5000).optional().default([]),
  capabilities: z.array(z.literal('profile-intake-v1')).max(1).optional(),
  profiles: z.array(profile).max(5000),
  // My info items (newer backups only; older files simply have none).
  documents: z.array(z.object({
    id, slot: z.string().max(100).nullable(), kind: z.enum(['text', 'pdf']).optional().default('text'), title: text,
    content: z.string().max(14_000_000), createdAt: timestamp, updatedAt: timestamp,
  }).superRefine((d, ctx) => {
    if ((d.kind === 'text' && d.content.length > 200_000) || (d.kind === 'pdf' && !/^[A-Za-z0-9+/]*={0,2}$/.test(d.content))) {
      ctx.addIssue({code:'custom',message:'Invalid My info content.'});
    }
  })).max(5000).optional().default([]),
  notes: z.array(z.object({
    id: z.number().int().positive(), profileId:id, kind:z.enum(['text','pdf']), title:text,
    content:z.string().max(14_000_000), organized:z.boolean(), createdAt:timestamp,
    documentId: id.nullable().optional(),
  }).superRefine((n, ctx) => {
    if ((n.kind === 'text' && n.content.length > 200_000) || (n.kind === 'pdf' && !/^[A-Za-z0-9+/]*={0,2}$/.test(n.content))) {
      ctx.addIssue({code:'custom',message:'Invalid note content.'});
    }
  })).max(50_000),
  calls: z.array(z.object({
    id, startedAt:timestamp, endedAt:timestamp, profileId:id.nullable(), profileName:text.nullable(),
    mode:mode.nullable(), context:text, counterpart:z.string().max(120).optional().default(''), title:text, summary:summary.nullable(), notes:notes.nullable(),
    transcript:z.array(z.object({source:z.enum(['me','them']),text,at:timestamp,speaker:z.number().int().min(0).max(32).optional()})).max(100_000),
    suggestions:z.array(z.object({at:timestamp,text})).max(20_000),
    file:z.string().max(4096).nullable(), searchText:z.string().max(MAX_BACKUP_BYTES).optional().default(''),
  }).refine(c => c.endedAt >= c.startedAt, 'Invalid call dates.')).max(20_000),
  settings:settings.nullish(),
  workflow: WorkflowSchema.optional(),
});

/** Validate the complete file before starting a write transaction. Unknown keys are discarded. */
export function parseBackup(value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error('That backup contains invalid or oversized records. No data was imported.');
  const ids = new Set(result.data.profiles.map(p => p.id));
  if (ids.size !== result.data.profiles.length) throw new Error('That backup contains duplicate profiles. No data was imported.');
  if (new Set(result.data.documents.map(d => d.id)).size !== result.data.documents.length) throw new Error('That backup contains duplicate My info items. No data was imported.');
  if (new Set(result.data.intake.map(v => v.session.profileId)).size !== result.data.intake.length || result.data.intake.some(v => !ids.has(v.session.profileId) || v.sources.some(source => source.profileId !== v.session.profileId))) throw new Error('That backup contains invalid intake ownership. No data was imported.');
  const sourceIds = result.data.intake.flatMap(v => v.sources.map(s => s.id));
  if (new Set(sourceIds).size !== sourceIds.length) throw new Error('That backup contains duplicate intake sources. No data was imported.');
  return result.data;
}

export type ParsedBackup = ReturnType<typeof parseBackup>;
