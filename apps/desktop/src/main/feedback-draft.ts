import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { currentDraft, FeedbackDraft, type Draft } from '@clariprompt/shared/feedback';

export function createFeedbackDraftStore(directory: () => string) {
  const file = () => path.join(directory(), 'feedback-draft.json');
  return {
    get(): Draft | null {
      try { const draft = currentDraft(JSON.parse(readFileSync(file(), 'utf8'))); if (!draft) rmSync(file(), { force: true }); return draft; }
      catch { return null; }
    },
    set(input: Draft | null): void {
      const target = file();
      if (input === null) { rmSync(target, { force: true }); return; }
      const draft = FeedbackDraft.parse(input);
      mkdirSync(path.dirname(target), { recursive: true });
      const temporary = target + '.tmp';
      writeFileSync(temporary, JSON.stringify(draft), { mode: 0o600 });
      renameSync(temporary, target);
    },
  };
}
