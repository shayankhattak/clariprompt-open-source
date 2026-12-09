/**
 * A saved call as one Markdown document: summary, decisions, action items, follow-up email, speaking stats and
 * the transcript. Pastes cleanly into Notion, Google Docs, Confluence, Slack or an email.
 */
import { coachingStats, coachingTipText } from './coaching';
import { MODES } from './modes';
import { hasMultipleVoices, whoLabel, type CallDetail } from './types';

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
const tasks = (items: string[]) => items.map((i) => `- [ ] ${i}`).join('\n');

/** `transcript: false` leaves the transcript out (e.g. when sending a summary to a team channel). */
export function callMarkdown(c: CallDetail, o: { transcript?: boolean } = {}): string {
  const out: string[] = [];
  const s = c.summary;
  out.push(`# ${s?.title || c.title || 'Call'}`);
  const meta = [`**Date:** ${new Date(c.startedAt).toLocaleString('en-GB')}`];
  const minutes = Math.max(1, Math.round((c.endedAt - c.startedAt) / 60_000));
  meta.push(`**Length:** about ${minutes} min`);
  if (c.counterpart) meta.push(`**With:** ${c.counterpart}`);
  if (c.profileName) meta.push(`**Profile:** ${c.profileName}${c.mode ? ` (${MODES[c.mode].label})` : ''}`);
  if (c.context && c.context !== c.title) meta.push(`**Context:** ${c.context}`);
  out.push(meta.join('  \n'));

  const section = (title: string, body: string) => body.trim() && out.push(`## ${title}\n\n${body}`);
  if (s) {
    section('Summary', s.summary);
    section('Key points', bullets(s.keyPoints));
    section('Decisions', bullets(s.decisions));
    section('My action items', tasks(s.myActions));
    section('Their action items', tasks(s.othersActions));
    section('Follow-up email', s.followUpEmail);
  } else if (c.notes) {
    section('Notes', c.notes.summary);
    section('Key points', bullets(c.notes.keyPoints));
    section('Decisions', bullets(c.notes.decisions ?? []));
    section('My action items', tasks(c.notes.myActions));
    section('Their action items', tasks(c.notes.othersActions));
    section('Open questions', bullets(c.notes.openQuestions));
  }

  const coach = coachingStats(c.transcript);
  if (coach) {
    section(
      'Speaking stats',
      bullets([
        `I spoke ${coach.talkSharePct}% of the words (${coach.myWords} of ${coach.myWords + coach.theirWords})`,
        `${coach.myTurns} turns, about ${coach.avgTurnWords} words each; longest about ${coach.longestTurnWords}`,
        `Questions I asked: ${coach.myQuestions}`,
        coach.fillersPer100 === null
          ? 'Filler words: counted for English calls only'
          : coach.fillers.length ? `Filler words: ${coach.fillers.map((f) => `"${f.phrase}" ×${f.count}`).join(', ')}` : 'Filler words: few or none recorded',
        ...coach.tips.map(coachingTipText),
      ]),
    );
  }

  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB');
  const multi = hasMultipleVoices(c.transcript);
  if (o.transcript !== false) section('Transcript', c.transcript.map((l) => `**${whoLabel(l, multi, true)}** (${time(l.at)}): ${l.text}`).join('\n\n'));
  return `${out.join('\n\n')}\n`;
}

/** A safe file name for the exported document. */
export function exportFileName(c: Pick<CallDetail, 'startedAt' | 'title' | 'summary'>): string {
  const title = (c.summary?.title || c.title || 'call').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'call';
  return `${new Date(c.startedAt).toISOString().slice(0, 10)} ${title}.md`;
}
