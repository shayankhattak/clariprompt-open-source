/** Pure helpers shared by the main window and the overlay for merging streamed live events. */
import type { Suggestion, TranscriptLineView, TranscriptUpdate } from '@clariprompt/shared/types';

export function mergeLine(prev: TranscriptLineView[], u: TranscriptUpdate, max = Infinity): TranscriptLineView[] {
  const i = prev.findIndex((l) => l.id === u.id);
  if (u.final && !u.text) return i < 0 ? prev : prev.filter((l) => l.id !== u.id); // retracted (echo / empty)
  const line: TranscriptLineView = { id: u.id, source: u.source, text: u.text, final: u.final, speaker: u.speaker };
  const next = i < 0 ? [...prev, line] : prev.map((l, j) => (j === i ? line : l));
  return next.length > max ? next.slice(-max) : next;
}

export function mergeSuggestion(prev: Suggestion[], s: Suggestion, max = 6): Suggestion[] {
  const i = prev.findIndex((x) => x.id === s.id);
  if (i < 0) return [...prev, s].slice(-max);
  return prev.map((x, j) => (j === i ? s : x));
}

// Strip Electron's "Error invoking remote method 'x': " prefix and any error class name after it
// ("Error: ", "ServiceError: ", "TypeError: "), so people only ever read the message itself.
export const cleanError = (e: unknown) =>
  (e instanceof Error ? e.message : String(e))
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^(?:(?:[A-Z][A-Za-z]*)?Error:\s*)+/, '');

/** The service said the balance is used up (any wording of it), so the screen can offer credits instead. */
export const isCreditError = (message: string) => /out of credits|insufficient[_ ]credits|no credits|top up|trial (has )?(ended|finished)/i.test(message);
