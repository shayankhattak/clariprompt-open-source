/** Mock calls: questions and coaching come from ClariPrompt (prompts live on the server). */
import { LIMITS } from '@clariprompt/shared/api';
import { practiceKindFor, type PracticeKind } from '@clariprompt/shared/practice';
import type { AnswerStyle, ProDepth, Profile, Tier } from '@clariprompt/shared/types';
import { practiceFeedback as feedbackApi, practiceQuestions } from './features';

const brainOf = (p: Profile) => ({ brain: p.brain.slice(0, LIMITS.brainChars) });

export function generateQuestions(o: {
  profile: Profile;
  tier: Tier;
  n: number;
  kind: PracticeKind;
  jobDescription: string;
  avoid?: string[];
  /** Practise in this language (speech code). */
  language?: string;
  /** Pro only: thorough, or balanced at about half the credits. */
  depth?: ProDepth;
}): Promise<string[]> {
  return practiceQuestions({
    tier: o.tier,
    depth: o.depth ?? 'thorough',
    kind: practiceKindFor(o.profile.mode, o.kind),
    callType: o.profile.mode,
    n: o.n,
    profile: brainOf(o.profile),
    jobDescription: o.jobDescription.slice(0, LIMITS.jobDescriptionChars),
    avoid: (o.avoid ?? []).slice(0, 20).map((q) => q.slice(0, 600)),
    ...(o.language ? { language: o.language } : {}),
  });
}

export function practiceFeedback(o: {
  profile: Profile;
  tier: Tier;
  kind: PracticeKind;
  question: string;
  answer: string;
  jobDescription: string;
  style: AnswerStyle;
  voice: string;
  language?: string;
  depth?: ProDepth;
}): Promise<string> {
  return feedbackApi({
    tier: o.tier,
    depth: o.depth ?? 'thorough',
    kind: practiceKindFor(o.profile.mode, o.kind),
    callType: o.profile.mode,
    question: o.question.slice(0, LIMITS.questionChars),
    answer: o.answer.slice(0, LIMITS.answerChars),
    profile: brainOf(o.profile),
    jobDescription: o.jobDescription.slice(0, LIMITS.jobDescriptionChars),
    style: o.style,
    voice: o.voice.slice(0, LIMITS.voiceChars),
    ...(o.language ? { language: o.language } : {}),
  });
}
