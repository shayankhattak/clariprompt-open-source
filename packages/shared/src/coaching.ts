/**
 * Speaking stats for a finished call, computed from the transcript on the user's own device (no AI, no cost).
 * Measured from what speech recognition wrote down, so they are approximate: recognizers often leave out
 * "um" and "uh", and timing comes from when each line started.
 */
import { countQuestions, countWords as count, looksEnglish } from './text';
import type { Source } from './types';

export interface CoachingLine {
  source: Source;
  text: string;
  at: number;
}

export interface CoachingStats {
  /** Share of the words spoken by the user, 0..100. */
  talkSharePct: number;
  myWords: number;
  theirWords: number;
  /** Times the user spoke (consecutive lines from the same side count as one turn). */
  myTurns: number;
  /** Average words per user turn. */
  avgTurnWords: number;
  /** The user's longest uninterrupted stretch, in words. */
  longestTurnWords: number;
  /** Questions the user asked. */
  myQuestions: number;
  /** Filler words and phrases the user used, most frequent first. */
  fillers: { phrase: string; count: number }[];
  /** Fillers per 100 words the user spoke. */
  fillersPer100: number | null; // null when the call isn't in English (filler words are English-only for now)
  /** Observations, empty when there is too little to say. Codes, so each screen can word them in its own language. */
  tips: CoachingTip[];
}

export type CoachingTip =
  | { id: 'talkedMost' }
  | { id: 'talkedLittle' }
  | { id: 'longAnswer'; words: number }
  | { id: 'manyFillers'; rate: number; phrase: string }
  | { id: 'noQuestions' };

/** English wording (Markdown export, and the source the screens translate). */
export function coachingTipText(tip: CoachingTip): string {
  switch (tip.id) {
    case 'talkedMost': return 'You did most of the talking. Pausing to ask a question lets the other side share what matters to them.';
    case 'talkedLittle': return 'You spoke little. Short summaries of what you heard ("So the main issue is…") show you are engaged.';
    case 'longAnswer': return `Your longest answer ran about ${tip.words} words. Lead with the main point, then check whether they want more detail.`;
    case 'manyFillers': return `Filler words came up often (${tip.rate} per 100 words, mostly "${tip.phrase}"). A short pause works better.`;
    case 'noQuestions': return 'You asked no questions. One or two good questions keep a conversation two-way.';
  }
}

const FILLERS = ['um', 'uh', 'erm', 'you know', 'i mean', 'basically', 'actually', 'literally', 'sort of', 'kind of', 'like i said', 'to be honest'];

const countWords = (t: string) => count(t); // per word in any script

function countPhrase(text: string, phrase: string): number {
  const re = new RegExp(`(^|[^\\p{L}'])${phrase.replace(/ /g, '\\s+')}(?=$|[^\\p{L}'])`, 'giu');
  return (text.match(re) ?? []).length;
}

export function coachingStats(lines: CoachingLine[]): CoachingStats | null {
  const ordered = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.at - b.at);
  const turns: { source: Source; text: string }[] = [];
  for (const l of ordered) {
    const last = turns[turns.length - 1];
    if (last && last.source === l.source) last.text += ` ${l.text}`;
    else turns.push({ source: l.source, text: l.text });
  }
  const mine = turns.filter((t) => t.source === 'me');
  const myWords = mine.reduce((n, t) => n + countWords(t.text), 0);
  const theirWords = turns.filter((t) => t.source === 'them').reduce((n, t) => n + countWords(t.text), 0);
  if (myWords + theirWords < 30 || !mine.length) return null;

  const myText = mine.map((t) => t.text).join('\n');
  // Filler words are English-only for now; other languages get no filler stat rather than a wrong one.
  const english = looksEnglish(turns.map((t) => t.text).join('\n'));
  const fillers = (english ? FILLERS : []).map((phrase) => ({ phrase, count: countPhrase(myText, phrase) }))
    .filter((f) => f.count > 0)
    .sort((a, b) => b.count - a.count);
  const fillerTotal = fillers.reduce((n, f) => n + f.count, 0);
  const longestTurnWords = Math.max(...mine.map((t) => countWords(t.text)));
  const stats: CoachingStats = {
    talkSharePct: Math.round((myWords / (myWords + theirWords)) * 100),
    myWords,
    theirWords,
    myTurns: mine.length,
    avgTurnWords: Math.round(myWords / mine.length),
    longestTurnWords,
    myQuestions: countQuestions(myText),
    fillers: fillers.slice(0, 5),
    fillersPer100: english && myWords ? Math.round((fillerTotal / myWords) * 1000) / 10 : null,
    tips: [],
  };

  const tips = stats.tips;
  if (stats.talkSharePct >= 70) tips.push({ id: 'talkedMost' });
  else if (stats.talkSharePct <= 20 && theirWords > 150) tips.push({ id: 'talkedLittle' });
  if (longestTurnWords >= 220) tips.push({ id: 'longAnswer', words: longestTurnWords });
  if (stats.fillersPer100 !== null && stats.fillersPer100 >= 4) tips.push({ id: 'manyFillers', rate: stats.fillersPer100, phrase: stats.fillers[0].phrase });
  if (stats.myQuestions === 0 && mine.length >= 4) tips.push({ id: 'noQuestions' });
  return stats;
}
