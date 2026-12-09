import { z } from 'zod';
import { safeHttps } from './links';

export const BookingSettingsSchema = z.object({
  enabled: z.boolean(), slug: z.string().min(4).max(48).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  displayName: z.string().trim().min(1).max(100), title: z.string().trim().min(1).max(120),
  duration: z.number().int().min(15).max(120).multipleOf(15), buffer: z.number().int().min(0).max(60).multipleOf(5),
  timezone: z.string().max(100).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; } }, 'Choose a valid time zone.'),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(v => new Set(v).size === v.length),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  minNoticeHours: z.number().int().min(1).max(168), horizonDays: z.number().int().min(1).max(60),
  locationUrl: z.string().max(2000).refine(v => !v || !!safeHttps(v), 'Use an HTTPS meeting link.'),
  questions: z.array(z.string().trim().min(1).max(250)).max(5),
}).refine(v => v.startTime < v.endTime, 'Availability must finish after it starts.')
  .refine(v => Number(v.startTime.slice(3)) % 15 === 0 && Number(v.endTime.slice(3)) % 15 === 0, 'Use quarter-hour availability times.');
export type BookingSettings = z.infer<typeof BookingSettingsSchema>;
export const defaultBookingSettings = (slug: string): BookingSettings => ({ enabled: false, slug, displayName: 'Your host', title: 'Discovery call', duration: 30, buffer: 10, timezone: 'UTC', days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '17:00', minNoticeHours: 4, horizonDays: 30, locationUrl: '', questions: ['What would you like to discuss?'] });
export const BookRequest = z.object({ requestId: z.uuid(), startsAt: z.number().int().positive(), name: z.string().trim().min(1).max(120), email: z.email().max(254), answers: z.array(z.string().max(2000)).max(5), website: z.string().max(0).optional() }).strict();
export type BookRequest = z.infer<typeof BookRequest>;
export interface BusyTime { startsAt: number; endsAt: number }
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Iterate actual UTC instants: nonexistent DST times disappear and repeated times remain distinct. */
export function availableSlots(settings: BookingSettings, date: string, busy: BusyTime[], now = Date.now()): number[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) return [];
  const anchor = Date.parse(date + 'T00:00:00Z'), horizon = now + settings.horizonDays * 86400000;
  if (anchor < now - 2 * 86400000 || anchor > horizon + 86400000) return [];
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const start = minutes(settings.startTime), end = minutes(settings.endTime), duration = settings.duration * 60000, gap = settings.buffer * 60000;
  const days: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const slots: number[] = [];
  for (let time = anchor - 14 * 3600000; time < anchor + 38 * 3600000; time += 15 * 60000) {
    if (time < now + settings.minNoticeHours * 3600000 || time > horizon) continue;
    const p = Object.fromEntries(formatter.formatToParts(time).map(v => [v.type, v.value]));
    if (`${p.year}-${p.month}-${p.day}` !== date || !settings.days.includes(days[p.weekday])) continue;
    const minute = Number(p.hour) * 60 + Number(p.minute);
    if (minute < start || minute + settings.duration > end || (minute - start) % 15 !== 0) continue;
    // An event spanning a clock change must still finish inside that day's business hours.
    const e = Object.fromEntries(formatter.formatToParts(time + duration).map(v => [v.type, v.value]));
    if (e.day !== p.day || Number(e.hour) * 60 + Number(e.minute) > end) continue;
    if (busy.some(b => time < b.endsAt + gap && time + duration + gap > b.startsAt)) continue;
    slots.push(time);
  }
  return slots;
}
export function bookingIcs(meeting: { id: string; title: string; startsAt: number; endsAt: number; joinUrl: string; description?: string }): string {
  const escape = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const stamp = (v: number) => new Date(v).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ClariPrompt//Booking//EN', 'BEGIN:VEVENT', `UID:${escape(meeting.id)}@clariprompt`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(meeting.startsAt)}`, `DTEND:${stamp(meeting.endsAt)}`, `SUMMARY:${escape(meeting.title)}`, `DESCRIPTION:${escape(meeting.description || '')}`, `LOCATION:${escape(meeting.joinUrl)}`, 'END:VEVENT', 'END:VCALENDAR'];
  const encoder = new TextEncoder();
  const folded = lines.map(line => { let chunk = '', size = 0, result = ''; for (const c of line) { const bytes = encoder.encode(c).length; if (size + bytes > 74) { result += chunk + '\r\n '; chunk = ''; size = 1; } chunk += c; size += bytes; } return result + chunk; });
  return folded.join('\r\n') + '\r\n';
}
