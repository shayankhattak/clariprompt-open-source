/**
 * The readable transcript of a call (Markdown), written after every call on the desktop and downloaded from
 * History in the browser app. The words come from the host in the user's screen language; English otherwise.
 */
import { MODES, type Mode } from './modes';
import { hasMultipleVoices, type Source } from './types';

export interface TranscriptLabels {
  /** BCP 47 code for dates and times. */
  locale: string;
  heading: string; // "Transcript — {date}"
  profile: string;
  context: string;
  with: string;
  suggested: string;
  me: string;
  them: string;
  speaker: string; // "Interviewer {n}"
  modes?: Partial<Record<Mode, string>>;
}

export const ENGLISH_TRANSCRIPT_LABELS: TranscriptLabels = {
  locale: 'en-GB',
  heading: 'Transcript — {date}',
  profile: 'Profile',
  context: 'Context',
  with: 'With',
  suggested: 'Suggested',
  me: 'Me',
  them: 'Them',
  speaker: 'Interviewer {n}',
};

export interface TranscriptSource {
  startedAt: number;
  profileName: string | null;
  mode: Mode | null;
  context: string;
  counterpart?: string;
  transcript: { source: Source; text: string; at: number; speaker?: number }[];
  suggestions: { at: number; text: string }[];
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

export function transcriptMarkdown(c: TranscriptSource, labels: TranscriptLabels = ENGLISH_TRANSCRIPT_LABELS): string {
  const L = { ...ENGLISH_TRANSCRIPT_LABELS, ...labels };
  const time = (ms: number) => new Date(ms).toLocaleTimeString(L.locale);
  const multi = hasMultipleVoices(c.transcript);
  const who = (l: { source: Source; speaker?: number }) =>
    l.source === 'me' ? L.me : multi && typeof l.speaker === 'number' ? fill(L.speaker, { n: String(l.speaker + 1) }) : L.them;
  const entries = [
    ...c.transcript.map((u) => ({ at: u.at, md: `**${who(u)}** (${time(u.at)}): ${u.text}` })),
    ...c.suggestions.map((s) => ({ at: s.at, md: `> 💡 *${L.suggested}:* ${s.text.replace(/\n+/g, ' · ')}` })),
  ].sort((a, b) => a.at - b.at);
  const header = [`# ${fill(L.heading, { date: new Date(c.startedAt).toLocaleString(L.locale) })}`];
  if (c.profileName) {
    const mode = c.mode ? (L.modes?.[c.mode] ?? MODES[c.mode].label) : '';
    header.push(`${L.profile}: ${c.profileName}${mode ? ` (${mode})` : ''}`);
  }
  if (c.context.trim()) header.push(`${L.context}: ${c.context.trim()}`);
  if (c.counterpart?.trim()) header.push(`${L.with}: ${c.counterpart.trim()}`);
  return `${header.join('  \n')}\n\n${entries.map((e) => e.md).join('\n\n')}\n`;
}
