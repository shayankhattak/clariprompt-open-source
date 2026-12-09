import { shell } from 'electron';
import { request } from '@clariprompt/app/engine/http';
import { WorkflowAction, SchedulerStateSchema, safeHttps } from '@clariprompt/shared/workflow';
import { BookingSettingsSchema } from '@clariprompt/shared/scheduling';
import { secureIpc } from './security';
import { getWorkflow, actWorkflow } from './workflow';
import { QueueFollowUp, RemoteFollowUp } from '@clariprompt/shared/follow-ups';
import { flushFollowUps } from './follow-ups';
import { z } from 'zod';
import { CalendarConnections, CalendarEvents, CalendarProvider, CalendarSelection } from '@clariprompt/shared/calendars';
import { API_BASE } from './service/config';
import { registerProfessionalWorkspaceIpc } from './ipc-professional-workspace';

export function registerWorkflowIpc() {
  registerProfessionalWorkspaceIpc();
  const followUpTimer = setInterval(() => void flushFollowUps(), 30000); followUpTimer.unref();
  secureIpc.handle('follow-ups:queue', (_e, input: unknown) => request('/v1/account/follow-ups', { auth: true, method: 'POST', body: QueueFollowUp.parse(input) }));
  secureIpc.handle('follow-ups:list', async () => RemoteFollowUp.array().parse(await request('/v1/account/follow-ups', { auth: true })));
  secureIpc.handle('follow-ups:cancel', async (_e, callId: unknown) => {
    const id = z.uuid().parse(callId); await request('/v1/account/follow-ups/' + id, { auth: true, method: 'DELETE' });
  });
  secureIpc.handle('calendars:status', async () => CalendarConnections.parse(await request('/v1/account/calendars', { auth: true })));
  secureIpc.handle('calendars:connect', async (_e, raw: unknown) => {
    const provider = CalendarProvider.parse(raw);
    const response = await request<{ url: string }>('/v1/account/calendars/connect', { auth: true, method: 'POST', body: { provider } });
    const url = new URL(response.url);
    if (url.origin !== new URL(API_BASE).origin || url.pathname !== '/v1/calendars/authorize') throw Error('Calendar callback does not match this ClariPrompt service.');
    await shell.openExternal(url.toString());
  });
  secureIpc.handle('calendars:select', async (_e, id: unknown, selection: unknown) => { await request('/v1/account/calendars/' + z.uuid().parse(id) + '/selection', { auth: true, method: 'POST', body: CalendarSelection.parse(selection) }); });
  secureIpc.handle('calendars:disconnect', async (_e, id: unknown) => { await request('/v1/account/calendars/' + z.uuid().parse(id), { auth: true, method: 'DELETE' }); });
  secureIpc.handle('calendars:refresh', async (_e, id: unknown) => { await request('/v1/account/calendars/' + z.uuid().parse(id) + '/refresh', { auth: true, method: 'POST', body: {}, timeoutMs: 30000 }); });
  secureIpc.handle('calendars:retry', async (_e, id: unknown) => { await request('/v1/account/calendars/' + z.uuid().parse(id) + '/retry', { auth: true, method: 'POST', body: {} }); });
  secureIpc.handle('calendars:events', async (_e, from: unknown, to: unknown) => {
    const range = z.object({ from: z.number().int().positive(), to: z.number().int().positive() }).refine(v => v.to > v.from && v.to - v.from <= 15 * 86400000).parse({ from, to });
    return CalendarEvents.parse(await request('/v1/account/calendar-events?' + new URLSearchParams({ from: String(range.from), to: String(range.to) }), { auth: true, timeoutMs: 45000 }));
  });
  secureIpc.handle('calendars:feed', async (_e, enable: unknown) => request('/v1/account/calendar-feed', { auth: true, method: 'POST', body: { enable: z.boolean().parse(enable) } }));
  secureIpc.handle('workflow:get', () => getWorkflow());
  secureIpc.handle('workflow:act', (_e, action: unknown) => actWorkflow(WorkflowAction.parse(action)));
  secureIpc.handle('workflow:scheduler', async () => SchedulerStateSchema.parse(await request('/v1/account/scheduler', { auth: true })));
  secureIpc.handle('workflow:configure', async (_e, raw: unknown) => {
    await request('/v1/account/scheduler/configure', { auth: true, method: 'POST', body: BookingSettingsSchema.parse(raw) });
  });
  secureIpc.handle('workflow:sync', async () => {
    const result = SchedulerStateSchema.parse(await request('/v1/account/scheduler/sync', { auth: true, method: 'POST', body: {}, timeoutMs: 45000 }));
    actWorkflow({ type: 'import', scheduler: result }); return result;
  });
  secureIpc.handle('workflow:disconnect', async () => { await request('/v1/account/scheduler', { auth: true, method: 'DELETE' }); actWorkflow({ type: 'forget-meetings' }); });
  secureIpc.handle('workflow:cancel-booking', async (_e, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid booking.');
    await request('/v1/account/scheduler/' + id + '/cancel', { auth: true, method: 'POST', body: {} });
  });
  secureIpc.handle('workflow:open-url', async (_e, raw: unknown) => {
    if (typeof raw !== 'string' || raw.length > 65000) throw Error('Invalid link.');
    // mailto is constructed from a validated draft in the renderer; no arbitrary OS protocols.
    if (!safeHttps(raw) && !(raw.startsWith('mailto:') && !/[\r\n]/.test(raw))) throw Error('Unsupported link.');
    await shell.openExternal(raw);
  });
}
