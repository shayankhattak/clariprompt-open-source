/**
 * Which model serves which feature, output ceilings, and up-front cost estimates. The only place model ids
 * live; customers only ever see "Fast" and "Pro".
 */
import type { ProDepth, Tier } from '@clariprompt/shared/types';


/** Considered work where depth matters more than speed: summaries, practice, organizing. */
export const TIER_MODEL: Record<Tier, string> = {
  fast: 'claude-haiku-5-5',
  pro: 'claude-opus-5-5',
};
/**
 * Live answers, where the other person is waiting. Pro uses a model whose thinking can be switched off (the
 * deep model always thinks first, which delays the first word).
 */
export const LIVE_MODEL: Record<Tier, string> = {
  fast: TIER_MODEL.fast,
  pro: 'claude-sonnet-5-5',
};
/**
 * Pro after-call summaries and practice, by the customer's choice: thorough uses the deepest model, balanced
 * one whose tokens cost half as much. Fast is unaffected by the choice.
 */
export const DEPTH_MODEL: Record<ProDepth, string> = {
  thorough: TIER_MODEL.pro,
  balanced: 'claude-sonnet-5-5',
};
export const consideredModel = (tier: Tier, depth: ProDepth = 'thorough') => (tier === 'pro' ? DEPTH_MODEL[depth] : TIER_MODEL.fast);
export const NOTES_MODEL = TIER_MODEL.fast;
export const ORGANIZER_MODEL = TIER_MODEL.pro;
/** Short, frequent jobs during a call (translation). */
export const TRANSLATE_MODEL = TIER_MODEL.fast;

/** Automatic model fallback stays disabled until all routed models have verified rate coverage. */
const PRO_MODELS = new Set([TIER_MODEL.pro, LIVE_MODEL.pro, DEPTH_MODEL.balanced]);
export const isProModel = (model: string) => PRO_MODELS.has(model);

/**
 * The thinking setting each model accepts with thinking off, or none where it cannot be switched off.
 *   Haiku: 'disabled' · Sonnet 5.5: 'between_tools' (no thinking before the answer) · Opus 5.5: always thinks.
 */
export function thinkingOff(model: string): { thinking: { type: 'disabled' | 'between_tools' } } | Record<string, never> {
  if (model === TIER_MODEL.fast) return { thinking: { type: 'disabled' } };
  if (model === LIVE_MODEL.pro) return { thinking: { type: 'between_tools' } };
  return {};
}

export type Feature = 'suggest' | 'warm' | 'notes' | 'summary' | 'organize' | 'practice_questions' | 'practice_feedback' | 'voice_style_turn' | 'voice_style_draft' | 'translate' | 'workspace';

/**
 * Output token ceilings (they include thinking where the model thinks). The Pro model cannot switch
 * thinking off, so it gets extra room.
 */
export const MAX_TOKENS: Record<Feature, Record<Tier, number>> = {
  workspace: { fast: 3500, pro: 6000 },
  voice_style_turn: { fast: 180, pro: 180 },
  voice_style_draft: { fast: 700, pro: 700 },
  suggest: { fast: 600, pro: 900 }, // Pro live answers no longer think first
  warm: { fast: 0, pro: 0 },
  notes: { fast: 1_600, pro: 1_600 },
  summary: { fast: 4_000, pro: 8_000 },
  organize: { fast: 16_000, pro: 16_000 },
  practice_questions: { fast: 1_700, pro: 5_700 },
  practice_feedback: { fast: 900, pro: 4_900 },
  translate: { fast: 400, pro: 400 },
};
