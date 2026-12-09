/**
 * Memory across calls. Earlier calls with the same person or company are condensed into a short brief that
 * travels with each live answer, so suggestions can recall what was promised, decided or left open. The calls
 * stay on the user's device; only this brief is sent, and only during a call with that person.
 */
import { LIMITS } from './api';
import type { CallSummary, LiveNotes } from './types';

export interface PastCall {
  startedAt: number;
  title: string;
  summary: CallSummary | null;
  notes: LiveNotes | null;
}

/** "Lena (GreenLeaf)" and " lena  (greenleaf) " are the same counterpart. */
export const normalizeCounterpart = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const list = (label: string, items: string[] | undefined, max: number) =>
  items?.length ? `${label}: ${items.slice(0, max).join('; ')}` : '';

/** Most recent calls first, cut to the size the server accepts. '' when there is nothing useful. */
export function buildMemory(calls: PastCall[], maxChars: number = LIMITS.memoryChars): string {
  const blocks: string[] = [];
  let used = 0;
  for (const c of [...calls].sort((a, b) => b.startedAt - a.startedAt)) {
    const s = c.summary;
    const n = c.notes;
    const parts = s
      ? [s.summary, list('Decided', s.decisions, 4), list('I committed to', s.myActions, 5), list('They committed to', s.othersActions, 5), list('Open questions', n?.openQuestions, 3)]
      : n
        ? [n.summary, list('I committed to', n.myActions, 5), list('They committed to', n.othersActions, 5), list('Open questions', n.openQuestions, 3)]
        : [];
    const body = parts.filter(Boolean).join('\n');
    if (!body.trim()) continue;
    const block = `- ${day(c.startedAt)} · ${c.title}\n${body}`;
    if (used + block.length + 2 > maxChars) {
      if (!blocks.length) blocks.push(block.slice(0, maxChars));
      break;
    }
    blocks.push(block);
    used += block.length + 2;
  }
  return blocks.join('\n\n');
}
