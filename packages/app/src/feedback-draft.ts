import { currentDraft, FeedbackDraft, type DraftStore } from '@clariprompt/shared/feedback';

/** Public-site drafts are device-only; app hosts use their existing per-account stores instead. */
export function localFeedbackDraft(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, key = 'cp.feedback.draft.v1'): DraftStore {
  return {
    async get() {
      const raw = storage.getItem(key);
      if (!raw) return null;
      let value: unknown;
      try { value = JSON.parse(raw); } catch { storage.removeItem(key); return null; }
      const draft = currentDraft(value);
      if (!draft) storage.removeItem(key);
      return draft;
    },
    async set(draft) { if (draft === null) storage.removeItem(key); else storage.setItem(key, JSON.stringify(FeedbackDraft.parse(draft))); },
  };
}
