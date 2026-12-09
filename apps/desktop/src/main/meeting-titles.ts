/** Which meeting app a window title belongs to (pure, so it can be tested without Electron). */
const PATTERNS: { app: string; re: RegExp }[] = [
  { app: 'Zoom', re: /^zoom meeting\b|^zoom webinar\b/i },
  { app: 'Microsoft Teams', re: /\b(meeting|call)\b.*\|\s*microsoft teams/i },
  { app: 'Google Meet', re: /\bmeet\s*[-–—]\s*[a-z]{3}-[a-z]{4}-[a-z]{3}\b/i },
  { app: 'Webex', re: /webex/i },
];

export function meetingFromTitle(title: string): string | null {
  if (/clariprompt/i.test(title)) return null;
  if (/webex/i.test(title) && !/meeting|call/i.test(title)) return null;
  return PATTERNS.find((p) => p.re.test(title))?.app ?? null;
}

/** Checks in a row without the call window before offering to stop (titles change briefly, e.g. in Teams). */
export const ENDED_AFTER_TICKS = 2;

/**
 * Watches for the call window of a running call to go away. Feed it the meeting apps whose call windows are
 * open on each check; it returns the app to offer stopping for, once. Calls in apps it can't recognise (a
 * browser tab without a known title, WhatsApp) never produce an offer, rather than a wrong one.
 */
export class MeetingEndWatch {
  private seen: string | null = null;
  private missing = 0;

  tick(openApps: string[]): string | null {
    if (openApps.length) {
      this.seen = openApps[0];
      this.missing = 0;
      return null;
    }
    if (!this.seen || ++this.missing < ENDED_AFTER_TICKS) return null;
    const app = this.seen;
    this.seen = null; // offered once; a new call window starts the watch again
    this.missing = 0;
    return app;
  }

  reset(): void {
    this.seen = null;
    this.missing = 0;
  }
}
