/**
 * Prepared answers. Every answer predicts one or two follow-up questions (NEXT). Answers to those are written
 * in the background, so when the other side asks one of them the answer is on screen at once instead of a
 * second or two later. This decides whether what they actually said is one of the predicted questions.
 */

import { wordsOf } from '@clariprompt/shared/text';

const STOP = new Set(
  ('a an the and or but if then so to of in on at for from by with about as into over after before is are was were be been ' +
    'being am do does did doing have has had having i me my we our you your he she it they them their this that these those ' +
    'what which who whom whose when where why how can could would should will shall may might must just really very also ' +
    'there here any some all more most other such own same than too s t don ok okay um uh like well right yeah tell')
    .split(' '),
);

// One-character words carry meaning in Chinese and Japanese; elsewhere they are mostly noise.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Lowercase content words in any language, without filler and very common English words. */
export function contentWords(text: string): Set<string> {
  return new Set(
    wordsOf(text)
      .map((w) => w.replace(/^['’]+|['’]+$/g, ''))
      .filter((w) => (w.length > 1 || CJK.test(w)) && !STOP.has(w)),
  );
}

/** How alike two utterances are (Jaccard index over content words), and how many content words they share. */
export function similarity(a: string, b: string): { score: number; shared: number } {
  const A = contentWords(a);
  const B = contentWords(b);
  if (!A.size || !B.size) return { score: 0, shared: 0 };
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return { score: shared / (A.size + B.size - shared), shared };
}

/**
 * The prepared question that `said` matches, or -1. Strict on purpose: showing an answer to a different
 * question is worse than waiting a second for a fresh one.
 */
export function matchPrepared(said: string, questions: string[]): number {
  // A bag of words cannot distinguish opposite questions, changed numbers, or who did what.
  // Accept only the same ordered words, with conversational padding removed. A missed
  // paraphrase falls back to a fresh answer rather than risking an incorrect instant answer.
  const padding = new Set(['okay', 'ok', 'so', 'and', 'um', 'uh', 'well', 'right', 'yeah', 'great', 'please']);
  const key = (text: string) => {
    const words = wordsOf(text.replace(/\b(what|who|where|when|why|how)['’]s\b/gi, '$1 is').replace(/n['’]t\b/gi, ' not'));
    while (words.length && padding.has(words[0])) words.shift();
    while (words.length && padding.has(words.at(-1)!)) words.pop();
    if (words.slice(-3).join(' ') === 'at the moment') words.splice(-3);
    return words;
  };
  const wanted = key(said);
  if (!wanted.length) return -1;
  const matches = questions.map((q, i) => ({ i, words: key(q) }))
    .filter(q => q.words.length === wanted.length && q.words.every((w, i) => w === wanted[i]));
  return matches.length === 1 ? matches[0].i : -1;
}
