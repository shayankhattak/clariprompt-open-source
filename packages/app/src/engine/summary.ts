/** After-call summary: requested from ClariPrompt (Fast by default, Pro on request), saved locally. */
import { LIMITS } from '@clariprompt/shared/api';
import { isTier, type AnswerStyle, type AppSettings, type CallDetail, type CallSummary, type LiveNotes, type ProDepth, type Profile, type Tier } from '@clariprompt/shared/types';
import { summary as summaryApi } from './features';
import type { TranscriptLine } from './suggester';

/** Saved calls use identical context and fallback-profile policy in both hosts. */
export function savedCallSummaryInput(call: CallDetail, profile: Profile | null, settings: AppSettings, tier: unknown): Parameters<typeof summarizeCall>[0] {
  return {
    profile: profile ?? { id: '', name: call.profileName ?? 'Call', mode: call.mode ?? 'custom', brain: '', conflicts: [], gaps: [], organizedAt: null, createdAt: call.startedAt },
    context: call.context, lines: call.transcript, notes: profile?.restrictedHistory ? null : call.notes, suggestions: profile?.restrictedHistory ? [] : call.suggestions,
    style: settings.answerStyle, voice: settings.voiceProfile, tier: isTier(tier) ? tier : 'fast',
    depth: settings.proDepth, writeIn: settings.writeIn,
  };
}

export async function summarizeCall(input: {
  profile: Profile;
  context: string;
  lines: TranscriptLine[];
  notes: LiveNotes | null;
  suggestions?: { at: number; text: string }[];
  style?: AnswerStyle;
  voice?: string;
  tier?: Tier;
  /** Pro only: thorough, or balanced at about half the credits. */
  depth?: ProDepth;
  sessionRef?: string;
  /** What the call was in (speech code); unknown for older saved calls. */
  callLanguage?: string;
  /** Write the summary in this language ('' = the call's language). */
  writeIn?: string;
}): Promise<CallSummary> {
  if (input.lines.length < 2) throw new Error('Not enough was said for a summary.');
  return summaryApi({
    sessionRef: input.sessionRef ?? '',
    tier: input.tier ?? 'fast',
    depth: input.depth ?? 'thorough',
    profile: { mode: input.profile.mode, brain: input.profile.brain.slice(0, LIMITS.brainChars) },
    context: input.context.slice(0, LIMITS.contextChars),
    lines: input.lines.slice(-LIMITS.summaryLines).map((l) => ({ ...l, text: l.text.slice(0, LIMITS.lineChars) })),
    notes: input.notes,
    suggestions: (input.suggestions ?? []).slice(-LIMITS.summarySuggestions).map((x) => ({ at: x.at, text: x.text.slice(0, 2_000) })),
    style: input.style ?? 'simple',
    voice: (input.voice ?? '').slice(0, LIMITS.voiceChars),
    ...(input.callLanguage ? { callLanguage: input.callLanguage } : {}),
    writeIn: input.writeIn ?? '',
  });
}

/** Put the summary right after the header of a saved Markdown transcript (replacing an older summary). */
export function insertSummary(markdown: string, s: CallSummary): string {
  const [header, ...rest] = markdown.split('\n\n');
  const body = rest.join('\n\n').replace(/^## Summary:[\s\S]*?\n---\n\n?/, '');
  return `${header}\n\n${summaryMarkdown(s)}\n${body}`;
}

export function summaryMarkdown(s: CallSummary): string {
  const list = (title: string, items: string[]) => (items.length ? `### ${title}\n${items.map((i) => `- ${i}`).join('\n')}\n` : '');
  return [
    `## Summary: ${s.title}`,
    s.summary,
    '',
    list('Key points', s.keyPoints),
    list('Decisions', s.decisions),
    list('My action items', s.myActions),
    list('Their action items', s.othersActions),
    s.answerReview?.length
      ? `### How you answered\n${s.answerReview
          .map((r) => `- **${r.verdict.toUpperCase()}**: ${r.question}\n  - You said: ${r.howIAnswered}\n  - Better: ${r.better}`)
          .join('\n')}\n`
      : '',
    s.followUpEmail ? `### Follow-up email\n\n${s.followUpEmail}\n` : '',
    '---',
    '',
  ].join('\n');
}
