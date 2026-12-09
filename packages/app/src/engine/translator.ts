/**
 * Live translation: each finished line from the other side, also shown in the user's own language. Lines are
 * batched briefly so a burst of short sentences is one request. Failures are silent (the original line is
 * still there) apart from one notice, so a translation outage never interrupts the call.
 */
import { LIMITS } from '@clariprompt/shared/api';
import type { TranslateLanguage } from '@clariprompt/shared/languages';
import type { TranslationUpdate } from '@clariprompt/shared/types';
import { translate } from './features';
import { after, cancel, type Timer } from './timers';

const BATCH_MS = 250;

export class Translator {
  private queue: { id: string; text: string }[] = [];
  private timer?: Timer;
  private stopped = false;
  private warned = false;
  private readonly done = new Map<string, string>();

  constructor(
    private readonly o: {
      target: TranslateLanguage;
      sessionRef: string;
      emit: (t: TranslationUpdate) => void;
      onNotice: (message: string) => void;
    },
  ) {}

  /** Translations so far, by line id (for a window that opens mid-call). */
  current(): Record<string, string> {
    return Object.fromEntries(this.done);
  }

  add(id: string, text: string): void {
    if (this.stopped || !text.trim()) return;
    this.queue = this.queue.filter((q) => q.id !== id);
    this.queue.push({ id, text: text.slice(0, LIMITS.translateLineChars) });
    cancel(this.timer);
    if (this.queue.length >= LIMITS.translateLines) void this.flush();
    else this.timer = after(BATCH_MS, () => void this.flush());
  }

  stop(): void {
    this.stopped = true;
    cancel(this.timer);
    this.queue = [];
  }
  clear(): void { this.stop(); this.done.clear(); }

  private async flush(): Promise<void> {
    const lines = this.queue.splice(0, LIMITS.translateLines);
    if (!lines.length || this.stopped) return;
    try {
      const out = await translate({ sessionRef: this.o.sessionRef, target: this.o.target, lines });
      if (this.stopped) return;
      for (const t of out) {
        const original = lines.find((l) => l.id === t.id)?.text ?? '';
        // Already in the user's language: nothing to add under the line.
        if (!t.text.trim() || t.text.trim().toLowerCase() === original.trim().toLowerCase()) continue;
        this.done.set(t.id, t.text);
        this.o.emit({ id: t.id, text: t.text });
      }
    } catch {
      if (!this.warned) {
        this.warned = true;
        this.o.onNotice('Translation is unavailable right now. The transcript continues.');
      }
    }
  }
}
