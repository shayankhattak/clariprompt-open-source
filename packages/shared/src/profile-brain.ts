/**
 * What a call, practice round or summary reads from a profile.
 *
 * The organized knowledge base comes first. Text notes the user added since the last organize are appended,
 * so information counts as soon as it is added, even when organizing failed or never ran
 * (offline, out of credits, or the user didn't know to click Update). PDF notes can't be read raw; they only
 * count once organized.
 */
export interface UnorganizedNote {
  kind: 'text' | 'pdf';
  title: string;
  content: string;
}

export const RECENT_NOTES_HEADING = '## Recently added notes (not organized yet)';

export function brainForUse(brain: string, pending: UnorganizedNote[], limit: number): string {
  const base = brain.trim();
  const notes = pending.filter((n) => n.kind === 'text' && n.content.trim());
  if (!notes.length) return base.slice(0, limit);
  const raw = notes.map((n) => `### ${n.title.trim() || 'Note'}\n\n${n.content.trim()}`).join('\n\n');
  const combined = base ? `${base}\n\n${RECENT_NOTES_HEADING}\n\n${raw}` : raw;
  if (combined.length <= limit) return combined;
  // Preserve newer text when legacy profiles fill the budget. Do not append it beyond a full base.
  const recent = `${RECENT_NOTES_HEADING}\n\n${raw}`;
  if (recent.length >= limit) return recent.slice(-limit);
  return `${base.slice(0, Math.max(0, limit - recent.length - 2))}\n\n${recent}`.slice(0, limit);
}
