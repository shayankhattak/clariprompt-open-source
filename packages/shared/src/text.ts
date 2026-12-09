/**
 * Word handling that works in every language. Splitting on spaces fails for Chinese, Japanese and Thai
 * (no spaces between words) and ASCII-only patterns drop Arabic, Hindi, Urdu, Cyrillic and accented letters.
 * Intl.Segmenter (in Node and Chromium) finds word boundaries for all of them.
 */

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

/** Lowercased words in any script, without punctuation. */
export function wordsOf(text: string): string[] {
  if (segmenter) {
    const out: string[] = [];
    for (const s of segmenter.segment(text)) if (s.isWordLike) out.push(s.segment.toLocaleLowerCase());
    return out;
  }
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}'’ ]+/gu, ' ').split(/\s+/).filter(Boolean);
}

export const countWords = (text: string): number => wordsOf(text).length;

/**
 * The text after its first `n` words (as wordsOf counts them), without the punctuation and spaces that
 * separated them, first letter capitalised. "" when nothing is left.
 */
export function dropLeadingWords(text: string, n: number): string {
  if (n <= 0) return text;
  let cut = -1;
  if (segmenter) {
    let seen = 0;
    for (const s of segmenter.segment(text)) {
      if (!s.isWordLike) continue;
      if (++seen === n) { cut = s.index + s.segment.length; break; }
    }
  } else {
    let seen = 0;
    for (const m of text.matchAll(/[\p{L}\p{N}'’]+/gu)) {
      if (++seen === n) { cut = (m.index ?? 0) + m[0].length; break; }
    }
  }
  if (cut < 0) return '';
  const rest = text.slice(cut).replace(/^[\s\p{P}]+/u, '');
  return rest ? rest.charAt(0).toLocaleUpperCase() + rest.slice(1) : '';
}

/** Question marks used across languages: Latin, full-width (CJK), Arabic/Urdu/Persian, Greek, Armenian, Ethiopic. */
export const QUESTION_MARKS = /[?？؟;՞፧]/;
export const isQuestion = (text: string): boolean => QUESTION_MARKS.test(text);
export const countQuestions = (text: string): number => (text.match(/[?？؟;՞፧]/g) ?? []).length;

const ENGLISH_COMMON = new Set(['the', 'and', 'to', 'of', 'a', 'i', 'you', 'is', 'it', 'that', 'in', 'we', 'for', 'this', 'on', 'with', 'so', 'be', 'are', 'have', 'do', 'what', 'my', 'can']);

/** True when the text is mostly English (common English words make up a good share of it). */
export function looksEnglish(text: string): boolean {
  const words = wordsOf(text);
  if (words.length < 20) return false;
  return words.filter((w) => ENGLISH_COMMON.has(w)).length / words.length >= 0.12;
}
