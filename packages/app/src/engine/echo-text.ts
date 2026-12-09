/**
 * Recognising the other side's words in the user's own transcript (the mic hearing the speakers).
 *
 * Words come from wordsOf(): lowercased, any script. Speech recognition hears an echo slightly differently
 * from the original ("understood" / "understand"), so words are compared loosely.
 */

/** Same word, allowing small recognition differences in the ending ("understood" / "understand"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 5) return false;
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i >= 5 && i >= 0.7 * n;
}

const has = (list: string[], w: string) => list.some((x) => sameWord(w, x));

/** True if the mic utterance is (mostly) the speaker audio leaking into the mic. */
export function isEcho(me: string[], them: string[]): boolean {
  if (me.length === 0) return false;
  if (me.length < 3) return me.length === them.length && me.every((w, i) => sameWord(w, them[i]));
  return me.filter((w) => has(them, w)).length / me.length >= 0.6;
}

/**
 * A one- or two-word mic line ("Oh, okay.") that is how their line started, heard at the same moment: the
 * echo of their first words, cut off when the user's mic utterance ended.
 */
export function isEchoedOpening(me: string[], them: string[], gapMs: number): boolean {
  if (me.length === 0 || me.length >= 3 || Math.abs(gapMs) > 2_000 || them.length <= me.length) return false;
  return me.every((w, i) => sameWord(w, them[i]));
}

// An echo is heard in order, give or take a word recognised differently.
const BACK = 3;
const AHEAD = 6;
const MAX_MISSES = 3; // in a row: past this the user is talking
const MIN_SHARE = 0.7; // of the stripped words that must repeat them
const MIN_WORDS = 3;
// Scripts whose words are one or two characters long.
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/**
 * How many of the first words of a mic utterance repeat, in order, what the other side just said (`them`: their
 * recent words, oldest first). Happens when the user starts answering while the echo of the question is
 * still coming out of the speakers, so one mic line holds both. 0 when it doesn't start with an echo.
 */
export function echoPrefix(me: string[], them: string[]): number {
  // Where in their words the echo starts is not known ("and", "you" occur many times): try each place.
  let best = 0;
  for (let t = 0; t < them.length && best < me.length; t++) {
    if (me.length && sameWord(me[0], them[t])) best = Math.max(best, prefixFrom(me, them, t + 1));
  }
  return best;
}

/** echoPrefix with the first word matched just before `them[start]`. */
function prefixFrom(me: string[], them: string[], start: number): number {
  let j = start; // position in `them` just after the last matched word
  let hits = 1;
  let misses = 0;
  let best = 0;
  for (let i = 1; i < me.length; i++) {
    // Next few words first, then a word or two back (heard twice, or recognised in a slightly different order).
    const ahead = Math.min(them.length, j + AHEAD);
    let found = -1;
    for (let t = j; t < ahead && found < 0; t++) if (sameWord(me[i], them[t])) found = t;
    for (let t = Math.max(0, j - BACK); t < j && found < 0; t++) if (sameWord(me[i], them[t])) found = t;
    if (found < 0) {
      if (++misses > MAX_MISSES) break;
      continue;
    }
    misses = 0;
    hits++;
    j = Math.max(j, found + 1);
    if (hits / (i + 1) >= MIN_SHARE) best = i + 1;
  }
  // Short words ("it", "can", "and") repeat by chance: an echo has some real words in it.
  const real = me.slice(0, best).filter((w) => w.length >= 4 || DENSE.test(w)).length;
  return hits >= MIN_WORDS && best >= MIN_WORDS && real >= 2 ? best : 0;
}
