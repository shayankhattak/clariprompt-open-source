/**
 * Live meeting notes: every ~60 s, if new things were said, the new part of the transcript is sent to
 * ClariPrompt, which merges it into the running notes (key points, action items, open questions).
 *
 * Lines are tracked by id, not by position: a long sentence that started early can finish after later lines
 * (and is sorted before them), and echoes are removed after the fact, so positions move under us.
 */
import { LIMITS } from '@clariprompt/shared/api';
import type { Mode } from '@clariprompt/shared/modes';
import type { LiveNotes } from '@clariprompt/shared/types';
import { notes as notesApi } from './features';
import type { TranscriptLine } from './suggester';

// Each update rewrites the whole notes (output costs five times input), so not too often: about a minute, and
// only once a few things have been said. The end of the call is always merged (update(true)).
const INTERVAL_MS = 60_000;
const MIN_NEW_LINES = 5;

export type NotedLine = TranscriptLine & { id: string };

const clip = (lines: NotedLine[]): TranscriptLine[] =>
  lines.map(({ id: _id, ...l }) => ({ ...l, text: l.text.slice(0, LIMITS.lineChars) }));

export class NotesTaker {
  private notes: LiveNotes | null = null;
  private readonly merged = new Set<string>(); // ids of transcript lines already in the notes
  private busy: Promise<boolean> | null = null;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly o: {
      mode: Mode;
      context: string;
      memory?: string;
      refreshMemory?: () => Promise<{ memory: string; revision: string }>;
      sessionRef: string;
      getTranscript: () => NotedLine[];
      emit: (n: LiveNotes) => void;
      callLanguage?: string;
      writeIn?: string;
    },
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.update(), this.o.memory ? 30000 : INTERVAL_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  current(): LiveNotes | null {
    return this.notes;
  }
  private revision = '';
  invalidate(): void { this.notes = null; this.merged.clear(); }

  /**
   * Merge new transcript lines into the notes. `force` ignores the minimum-new-lines rule (end of the call).
   * Resolves true when the notes changed. A forced update waits for one already running, then catches up.
   */
  async update(force = false): Promise<boolean> {
    if (this.busy) {
      if (!force) return false;
      await this.busy.catch(() => false);
    }
    const run = this.merge(force);
    this.busy = run;
    try {
      return await run;
    } finally {
      if (this.busy === run) this.busy = null;
    }
  }

  private async merge(force: boolean): Promise<boolean> {
    if (this.o.refreshMemory) {
      try { const next = await this.o.refreshMemory(); if (next.revision !== this.revision) { this.invalidate(); this.revision = next.revision; } this.o.memory = next.memory; }
      catch { return false; }
    }
    const revision = this.revision;
    const lines = this.o.getTranscript();
    const fresh = lines.filter((l) => !this.merged.has(l.id)).slice(0, LIMITS.notesFreshLines);
    if (fresh.length === 0 || (!force && fresh.length < (this.o.memory ? 3 : MIN_NEW_LINES))) return false;
    const firstFresh = lines.indexOf(fresh[0]);
    const earlier = lines.slice(0, firstFresh).filter((l) => this.merged.has(l.id)).slice(-LIMITS.notesEarlierLines);
    try {
      const { updatedAt: _u, ...current } = this.notes ?? { updatedAt: 0 };
      const next = await notesApi({
        sessionRef: this.o.sessionRef,
        mode: this.o.mode,
        context: this.o.context.slice(0, LIMITS.contextChars),
        memory: this.o.memory?.slice(0, LIMITS.memoryChars),
        current: this.notes ? (current as Omit<LiveNotes, 'updatedAt'>) : null,
        earlier: clip(earlier),
        fresh: clip(fresh),
        ...(this.o.callLanguage ? { callLanguage: this.o.callLanguage } : {}),
        writeIn: this.o.writeIn ?? '',
      });
      if (this.o.refreshMemory && (await this.o.refreshMemory()).revision !== revision) { this.invalidate(); return false; }
      this.notes = { ...next, updatedAt: Date.now() };
      for (const l of fresh) this.merged.add(l.id);
      this.o.emit(this.notes);
      return true;
    } catch {
      return false; // skip this round (offline, out of credits); the next one retries the same lines
    }
  }
}
