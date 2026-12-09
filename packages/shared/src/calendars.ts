import { z } from 'zod';
import { MeetingSchema } from './workflow';

export const CalendarProvider = z.enum(['google', 'microsoft']);
export type CalendarProvider = z.infer<typeof CalendarProvider>;
export const CalendarInfo = z.object({ id: z.string().min(1).max(1024), name: z.string().max(250), writable: z.boolean(), primary: z.boolean(), timezone: z.string().max(100) });
export type CalendarInfo = z.infer<typeof CalendarInfo>;
export const CalendarConnection = z.object({ id: z.uuid(), revision: z.number().int().positive(), provider: CalendarProvider, label: z.string().max(254), calendars: z.array(CalendarInfo).max(100), checkIds: z.array(z.string().max(1024)).max(10), writeCalendar: z.string().max(1024).nullable(), error: z.string().max(500), pending: z.number().int().nonnegative(), failed: z.number().int().nonnegative() });
export type CalendarConnection = z.infer<typeof CalendarConnection>;
export const CalendarConnections = z.object({ providers: z.array(z.object({ id: CalendarProvider, configured: z.boolean() })), connections: z.array(CalendarConnection).max(10), feedEnabled: z.boolean(), feedConfigured: z.boolean(), notice: z.string().max(300).optional() });
export type CalendarConnections = z.infer<typeof CalendarConnections>;
export const CalendarSelection = z.object({ checkIds: z.array(z.string().min(1).max(1024)).max(10).refine(v => new Set(v).size === v.length), writeCalendar: z.string().min(1).max(1024).nullable() }).strict();
export const CalendarEvent = MeetingSchema.extend({ source: z.enum(['clariprompt', 'google', 'microsoft']), calendarName: z.string().max(250), busy: z.boolean(), allDay: z.boolean(), connectionId: z.string().nullable(), bookingId: z.string().nullable() });
export type CalendarEvent = z.infer<typeof CalendarEvent>;
export const CalendarEvents = z.object({ events: z.array(CalendarEvent).max(1200), errors: z.array(z.object({ connectionId: z.string(), message: z.string().max(500) })).max(10) });
export type CalendarEvents = z.infer<typeof CalendarEvents>;
export interface CalendarsApi {
  status(): Promise<CalendarConnections>;
  connect(provider: CalendarProvider): Promise<void>;
  select(id: string, selection: z.infer<typeof CalendarSelection>): Promise<void>;
  disconnect(id: string): Promise<void>;
  refresh(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  events(from: number, to: number): Promise<CalendarEvents>;
  feed(enable: boolean): Promise<{ url: string | null }>;
}
