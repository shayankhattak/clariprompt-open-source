import { BrowserWindow } from 'electron';
import { isIntegrationTarget, type IntegrationResult, type IntegrationsPatch } from '@clariprompt/shared/integrations';
import { autoSend, drainDeliveries, retryDelivery, integrationsView, sendCall, sendTest, updateIntegrations } from './integrations';
import { accountOperations } from './operation-guard';
import { secureIpc } from './security';

/** Tell every window how a send went (automatic sends finish in the background). */
export function reportIntegration(r: IntegrationResult): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('integrations:result', r);
}

/** A call just got its first summary: send it where the user turned automatic sending on. */
export const autoSendCall = (callId: string) => autoSend(callId, reportIntegration);

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);

export function registerIntegrationsIpc(): void {
  const timer = setInterval(() => { void accountOperations.run(() => drainDeliveries(reportIntegration)).catch(() => undefined); }, 15000);
  timer.unref();
  secureIpc.handle('integrations:retry', async (_e, id: unknown) => {
    if (typeof id !== 'string') throw Error('Invalid delivery.');
    await retryDelivery(id);
    await drainDeliveries(reportIntegration);
  });
  secureIpc.handle('integrations:get', () => integrationsView());
  secureIpc.handle('integrations:set', (_e, raw: unknown) => {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const patch: IntegrationsPatch = {
      slackUrl: str(p.slackUrl, 500), slackAuto: bool(p.slackAuto),
      webhookUrl: str(p.webhookUrl, 2_000), webhookSecret: str(p.webhookSecret, 200), webhookAuto: bool(p.webhookAuto),
      includeTranscript: bool(p.includeTranscript),
    };
    return updateIntegrations(patch);
  });
  secureIpc.handle('integrations:test', (_e, target: unknown) => {
    if (!isIntegrationTarget(target)) throw new Error('Unknown destination');
    return sendTest(target);
  });
  secureIpc.handle('integrations:send', (_e, target: unknown, callId: unknown) => {
    if (!isIntegrationTarget(target) || typeof callId !== 'string' || !callId) throw new Error('Invalid request');
    return sendCall(target, callId);
  });
}
