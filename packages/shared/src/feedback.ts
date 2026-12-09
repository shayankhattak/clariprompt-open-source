import { z } from 'zod';

export const FEEDBACK_CATEGORIES = ['problem', 'feature', 'general'] as const;
export const FEEDBACK_PLATFORMS = ['website', 'web', 'desktop'] as const;
export const FEEDBACK_STATUSES = ['new', 'reviewing', 'planned', 'completed', 'closed'] as const;
export const FEEDBACK_RETENTION_DAYS = 180;
export const SCREENSHOT_MAX_BYTES = 512 * 1024;
export const SCREENSHOT_MAX_EDGE = 1600;
export const SCREENSHOT_RETENTION_DAYS = 30;
export const DRAFT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Only bounded JPEGs, generated from a chosen file by the client. Never accept SVG/HTML or arbitrary data URLs. */
export function validScreenshot(data: string): boolean {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0 || data.length > Math.ceil(SCREENSHOT_MAX_BYTES / 3) * 4) return false;
  let bytes: string;
  try { bytes = atob(data); } catch { return false; }
  const at = (i: number) => bytes.charCodeAt(i);
  if (bytes.length > SCREENSHOT_MAX_BYTES || bytes.length < 20 || at(0) !== 255 || at(1) !== 216 || at(bytes.length - 2) !== 255 || at(bytes.length - 1) !== 217) return false;
  let cursor = 2;
  while (cursor + 9 < bytes.length) {
    if (at(cursor++) !== 255) return false;
    while (at(cursor) === 255) cursor++;
    const marker = at(cursor++);
    if (marker === 218 || marker === 217) return false;
    const size = at(cursor) * 256 + at(cursor + 1);
    if (size < 2 || cursor + size > bytes.length) return false;
    if ([192, 193, 194].includes(marker)) {
      const height = at(cursor + 3) * 256 + at(cursor + 4), width = at(cursor + 5) * 256 + at(cursor + 6);
      return width > 0 && height > 0 && width <= SCREENSHOT_MAX_EDGE && height <= SCREENSHOT_MAX_EDGE;
    }
    cursor += size;
  }
  return false;
}
export const FeedbackScreenshot = z.object({ mime: z.literal('image/jpeg'), data: z.string().max(Math.ceil(SCREENSHOT_MAX_BYTES / 3) * 4).refine(validScreenshot, 'Choose a valid screenshot smaller than 512 KB.') }).strict();
export type Screenshot = z.infer<typeof FeedbackScreenshot>;
export const FeedbackDiagnostics = z.object({
  version: z.string().trim().max(80),
  system: z.string().trim().max(160),
  screen: z.literal('feedback'),
}).strict();
export const FeedbackBody = z.object({
  requestId: z.string().uuid(),
  category: z.enum(FEEDBACK_CATEGORIES),
  platform: z.enum(FEEDBACK_PLATFORMS),
  message: z.string().trim().min(10).max(5000),
  expected: z.string().trim().max(2000).default(''),
  email: z.union([z.literal(''), z.email().max(254)]).default(''),
  diagnostics: FeedbackDiagnostics.optional(),
  screenshot: FeedbackScreenshot.optional(),
}).strict();
export type FeedbackInput = z.input<typeof FeedbackBody>;
export type FeedbackDetails = z.infer<typeof FeedbackDiagnostics>;
export const FeedbackStatusBody = z.object({ status: z.enum(FEEDBACK_STATUSES) }).strict();
export const FeedbackRow = FeedbackBody.omit({ requestId: true, screenshot: true }).extend({
  id: z.string().uuid(), status: z.enum(FEEDBACK_STATUSES), createdAt: z.string(),
  updatedAt: z.string().optional(), hasScreenshot: z.boolean().default(false),
});
export const FeedbackList = z.object({ items: z.array(FeedbackRow), next: z.string().uuid().nullable() });
export type FeedbackItem = z.infer<typeof FeedbackRow>;
export const FeedbackDraft = z.object({
  version: z.literal(1), category: z.enum(FEEDBACK_CATEGORIES), message: z.string().max(5000),
  expected: z.string().max(2000), email: z.string().max(254), savedAt: z.number().finite(),
  lastRequest: z.object({ id: z.string().uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).optional(),
}).strict();
export type Draft = z.infer<typeof FeedbackDraft>;
export interface DraftStore { get(): Promise<Draft | null>; set(draft: Draft | null): Promise<void> }
export function currentDraft(value: unknown, now = Date.now()): Draft | null {
  const parsed = FeedbackDraft.safeParse(value);
  return parsed.success && parsed.data.savedAt <= now + 60000 && parsed.data.savedAt >= now - DRAFT_RETENTION_MS ? parsed.data : null;
}
