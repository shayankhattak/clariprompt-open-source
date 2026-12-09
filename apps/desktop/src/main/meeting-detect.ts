/**
 * Meeting detection, from window titles only (Electron's window list, zero-size thumbnails, no screenshots, no
 * native modules). Off in Settings.
 *   Not listening: when a Zoom, Teams, Google Meet or Webex call window appears, offer to start (a notification;
 *                  listening starts only when the user clicks it).
 *   Listening:     when the call window that was open during this call has gone, offer to stop, so a forgotten
 *                  session doesn't keep paying for whatever the PC plays. Nothing stops by itself.
 */
import { BrowserWindow, desktopCapturer, Notification } from 'electron';
import { meetingFromTitle, MeetingEndWatch } from './meeting-titles';
import { appText, mainText } from './main-i18n';

export interface MeetingApp {
  app: string;
  title: string;
}

export function startMeetingDetector(o: {
  enabled: () => boolean;
  listening: () => boolean;
  onOpen: (m: MeetingApp) => void;
  /** The call window of the running call has closed: offer to stop listening. */
  onEnded: (app: string) => void;
  intervalMs?: number;
}): () => void {
  let notified = new Set<string>(); // meeting windows already offered, until they close
  const ended = new MeetingEndWatch();
  let busy = false;
  const tick = async () => {
    if (busy || !o.enabled()) return;
    const listening = o.listening();
    if (!listening) ended.reset();
    if (!listening && !Notification.isSupported()) return;
    busy = true;
    try {
      const windows = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
      const meetings = windows.flatMap((w) => {
        const app = meetingFromTitle(w.name);
        return app ? [{ app, title: w.name }] : [];
      });
      const open = new Set(meetings.map((m) => m.title));
      if (listening) {
        // Already in this call: don't offer to start for it once listening stops.
        notified = new Set([...notified, ...open]);
        const app = ended.tick(meetings.map((m) => m.app));
        if (app) o.onEnded(app);
        return;
      }
      notified = new Set([...notified].filter((t) => open.has(t)));
      const found = meetings.find((m) => !notified.has(m.title)) ?? null;
      // The user is already looking at ClariPrompt: no need to interrupt.
      const focused = BrowserWindow.getFocusedWindow();
      if (found && !focused) {
        notified.add(found.title);
        const meeting = found;
        const n = new Notification({ title: mainText('meetingTitle', { app: meeting.app }), body: appText('notify.meetingBody'), silent: true });
        n.on('click', () => o.onOpen(meeting));
        n.show();
      } else if (found) notified.add(found.title);
    } catch {
      /* window list unavailable: try again next time */
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), o.intervalMs ?? 15_000);
  return () => clearInterval(timer);
}
