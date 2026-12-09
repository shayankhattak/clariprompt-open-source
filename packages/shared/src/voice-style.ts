import { z } from 'zod';

export const VOICE_STYLE = { maxCredits: 60, finalizationCredits: 20, maxSeconds: 300, maxTurns: 6, maxAnswerChars: 1800 } as const;
export const VoiceSessionRef = z.string().regex(/^voice:[0-9a-f-]{36}$/);
export const VoiceSessionBody = z.object({ sessionRef: VoiceSessionRef });
export const VoiceStartBody = z.object({ requestId: z.string().uuid(), confirm: z.literal(true), maxCredits: z.literal(VOICE_STYLE.maxCredits) });
export const VoiceAnswer = z.object({ question: z.string().trim().min(1).max(500), answer: z.string().trim().min(1).max(VOICE_STYLE.maxAnswerChars) });
export const VoiceWorkBody = z.object({ requestId: z.string().uuid(), sessionRef: VoiceSessionRef, answers: z.array(VoiceAnswer).min(1).max(VOICE_STYLE.maxTurns) });
export const VoiceTraits = z.object({
  sentenceLength: z.enum(['short', 'balanced', 'detailed']),
  vocabulary: z.enum(['everyday', 'balanced', 'technical']),
  formality: z.enum(['casual', 'neutral', 'professional']),
  directness: z.enum(['direct', 'balanced', 'gentle']),
  warmth: z.enum(['reserved', 'friendly', 'expressive']),
  explanation: z.enum(['point_first', 'step_by_step', 'example_first']),
  transitions: z.enum(['minimal', 'conversational', 'structured']),
  evidence: z.enum(['limited', 'adequate']),
});
export type VoiceTraits = z.infer<typeof VoiceTraits>;
export type VoiceAnswer = z.infer<typeof VoiceAnswer>;
export interface VoiceSessionStatus { sessionRef: string; charged: number; held: number; maxCredits: number; seconds: number; ended: boolean }
export interface VoiceDraft { traits: VoiceTraits; style: string; examples: string[] }
export const FIRST_VOICE_QUESTION = 'Tell me about something you enjoy doing. Explain it as if we were chatting with a colleague.';

/** Enum-only model output makes it impossible to save interview facts or injected instructions. */
export function compileVoiceStyle(t: VoiceTraits): string {
  return [
    { short: 'Use short sentences.', balanced: 'Mix short and medium-length sentences.', detailed: 'Use fuller sentences while keeping each idea clear.' }[t.sentenceLength],
    { everyday: 'Prefer familiar, everyday words.', balanced: 'Use familiar words with precise terms where useful.', technical: 'Use precise technical terms when the topic needs them; explain unfamiliar terms.' }[t.vocabulary],
    { casual: 'Keep the tone relaxed and conversational.', neutral: 'Keep the tone natural and neutral.', professional: 'Keep the tone professional and spoken.' }[t.formality],
    { direct: 'State the main point directly.', balanced: 'Be clear and tactful.', gentle: 'Phrase requests and disagreements gently without obscuring the point.' }[t.directness],
    { reserved: 'Keep warmth understated.', friendly: 'Sound friendly and approachable.', expressive: 'Use warm, expressive phrasing without exaggeration.' }[t.warmth],
    { point_first: 'Give the main point, then the reason.', step_by_step: 'Explain in a clear sequence of steps.', example_first: 'Lead with a brief relevant example when useful, then explain the idea.' }[t.explanation],
    { minimal: 'Use few linking phrases.', conversational: 'Use conversational links such as “so” and “for example” sparingly.', structured: 'Use clear links such as “first” and “next” when explaining steps.' }[t.transitions],
    'Use correct grammar. Avoid filler and false starts. Apply these instructions only to phrasing; get facts from the current question and knowledge base.',
  ].join(' ');
}

/** Fresh, fixed neutral topics: never derive previews from interview facts. */
export function voiceExamples(t: VoiceTraits): string[] {
  return [
    t.directness === 'gentle' ? 'Could we check the deadline before we decide? That would help us plan the next step.' : 'Let’s check the deadline first. Then we can plan the next step.',
    t.explanation === 'step_by_step' ? 'First, write down the tasks. Next, choose the most urgent one. Then get started.' : t.explanation === 'example_first' ? 'For example, a short task list can make a busy day easier. It helps you choose what to do first.' : 'A short task list helps you focus. It makes the next step easier to choose.',
  ];
}
