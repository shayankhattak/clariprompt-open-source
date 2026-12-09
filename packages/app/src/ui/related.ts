/** Text overlap is a navigation aid, never evidence that the model used a source. */
const words = (text: string) => new Set(text.toLocaleLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

export function relatedIndex(query: string, candidates: readonly string[]): number {
  const terms = words(query);
  let best = -1;
  let score = 0;
  candidates.forEach((text, index) => {
    const tokens = words(text);
    const overlap = [...terms].filter((term) => tokens.has(term)).length;
    const value = overlap / Math.sqrt(Math.max(terms.size, 1) * Math.max(tokens.size, 1));
    // Require multiple shared words; a single common word is not a useful match.
    if (overlap >= 2 && value >= 0.18 && value > score) { best = index; score = value; }
  });
  return best;
}

export const profilePassages = (brain: string): string[] => brain.split(/\n/).map((s) => s.replace(/^\s*[#*>-]+\s*/, '').trim()).filter((s) => s.length > 20);
