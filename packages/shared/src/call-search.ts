import type { CallSummary } from './types';

/** Identical searchable fields across SQLite and IndexedDB; storage indexing stays host-specific. */
export function callSearchText(call: {
  title: string; context: string; counterpart?: string; profileName: string | null;
  transcript: { text: string }[]; summary: CallSummary | null;
}): string {
  const parts = [call.title, call.context, call.counterpart ?? '', call.profileName ?? '', ...call.transcript.map(line => line.text)];
  if (call.summary) parts.push(call.summary.summary, ...call.summary.keyPoints, ...call.summary.myActions, ...call.summary.othersActions);
  return parts.join('\n').toLowerCase();
}
