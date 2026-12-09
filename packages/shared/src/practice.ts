/** Mock calls (Practice tab): shared types and the feedback parser. */
import type { Mode } from './modes';

export const PRACTICE_KINDS = {
  mixed: 'Mixed',
  technical: 'Technical',
  behavioural: 'Behavioural',
  coding: 'Coding round',
  tough: 'Tough moments',
} as const;
export type PracticeKind = keyof typeof PRACTICE_KINDS;
export const isPracticeKind = (v: unknown): v is PracticeKind => typeof v === 'string' && v in PRACTICE_KINDS;

/** The kinds offered for a call type: interviews keep their rounds; every other call is a mix or the hard moments. */
export function practiceKindsFor(callType: Mode): PracticeKind[] {
  return callType === 'interview' ? ['mixed', 'technical', 'behavioural', 'coding'] : ['mixed', 'tough'];
}

/** A kind that fits the call type (a saved interview-only kind falls back to a mix for other calls). */
export function practiceKindFor(callType: Mode, kind: PracticeKind): PracticeKind {
  return practiceKindsFor(callType).includes(kind) ? kind : 'mixed';
}

export interface PracticeFeedback {
  score: number | null; // 0–10
  good: string[];
  improve: string[];
  better: string;
}

/**
 * Parse "SCORE: 7/10 / GOOD: - … / IMPROVE: - … / BETTER ANSWER: …".
 * Tolerant of markdown bold, missing sections and small models' formatting slips.
 */
export function parseFeedback(raw: string): PracticeFeedback {
  const text = raw.replace(/\*\*/g, '').replace(/\r/g, '');
  const section = (name: string, next: string[]) => {
    const re = new RegExp(`(?:^|\\n)\\s*#*\\s*${name}\\s*:?([\\s\\S]*?)(?=\\n\\s*#*\\s*(?:${next.join('|')})\\s*:|$)`, 'i');
    return re.exec(text)?.[1].trim() ?? '';
  };
  const bullets = (s: string) =>
    s
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
      .filter(Boolean);
  const scoreMatch = /SCORE\s*:?\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?/i.exec(text);
  const score = scoreMatch ? Math.min(10, Math.max(0, Number(scoreMatch[1]))) : null;
  const all = ['SCORE', 'GOOD', 'IMPROVE', 'BETTER ANSWER'];
  const better = section('BETTER ANSWER', ['SCORE', 'GOOD', 'IMPROVE']);
  return {
    score,
    good: bullets(section('GOOD', all.filter((s) => s !== 'GOOD'))),
    improve: bullets(section('IMPROVE', all.filter((s) => s !== 'IMPROVE'))),
    better: better || (scoreMatch ? '' : text.trim()), // unparseable reply → show it as is
  };
}

/** One question per line → clean list (drops numbering, bullets, headings and chatter). */
export function parseQuestions(raw: string, n: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const q = line
      .replace(/\*\*/g, '')
      .replace(/^\s*(?:[-*•]|\d+[.):]|Q\d+[.):]?)\s*/i, '')
      .replace(/^"|"$/g, '')
      .trim();
    if (q.length < 12 || /^(here are|sure|questions?:)/i.test(q) || q.endsWith(':')) continue;
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
    if (out.length === n) break;
  }
  return out;
}
