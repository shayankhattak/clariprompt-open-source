/** The live-answer text format ("SAY / POINTS / CUES / NEXT / NOTE") and its tolerant parser. */

export interface ParsedSuggestion {
  say: string;
  points: string[];
  cues: string[];
  next: string[];
  note: string;
}

const LABELS = 'SAY|POINTS|CUES|NEXT|NOTE';

/** Parse "SAY / POINTS / CUES / NEXT / NOTE" (tolerant of partial, streaming text and preambles). */
export function parseSuggestion(rawIn: string): ParsedSuggestion {
  const raw = rawIn.replace(/^\s*LOOKUP:.*$/gm, ''); // internal search marker, never shown
  const start = raw.indexOf('SAY:');
  const t = start >= 0 ? raw.slice(start) : raw;
  const grab = (label: string) => {
    const m = t.match(new RegExp(`${label}:\\s*([\\s\\S]*?)(?=\\n?(?:${LABELS}):|$)`));
    return m ? m[1].trim() : '';
  };
  const points = grab('POINTS')
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  let cues = grab('CUES')
    .split(/\s*[·•,;]\s*|\n/)
    .map((c) => c.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  // Models that skip CUES: fall back to the first words of each point.
  if (!cues.length && points.length) cues = points.map((pt) => pt.split(/\s+/).slice(0, 4).join(' '));
  return {
    say: start >= 0 ? grab('SAY') : t.trim(),
    points,
    cues: cues.slice(0, 6),
    next: grab('NEXT')
      .split(/\s*\|\s*|\n/)
      .map((q) => q.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 2),
    note: grab('NOTE'),
  };
}
