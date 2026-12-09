import { secureIpc } from './security';
import { BrowserWindow, dialog, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import { callMarkdown, exportFileName } from '@clariprompt/shared/export';

import { deleteCall, getCall, listCalls, listCounterparts, setCallSummary, updateCall } from './calls';
import { savedCallSummaryInput, summarizeCall } from '@clariprompt/app/engine/summary';
import { insertSummaryIntoFile } from './summary-file';
import { getProfileForUse } from './profiles';
import { getSettings } from './settings';
import { autoSendCall } from './ipc-integrations';
import { mainText } from './main-i18n';
import { flushFollowUps } from './follow-ups';

const id = (v: unknown): string => {
  if (typeof v !== 'string' || !v) throw new Error('Invalid call id');
  return v;
};

/** `liveCallId`: the call being recorded right now, which can't be changed or deleted until it ends. */
export function registerCallIpc(liveCallId: () => string | null): void {
  secureIpc.handle('calls:list', (_e, query: unknown, options: unknown) => {
    const o = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;
    return listCalls(typeof query === 'string' ? query.slice(0, 200) : '', {
      limit: typeof o.limit === 'number' ? o.limit : undefined,
      offset: typeof o.offset === 'number' ? o.offset : undefined,
      profileId: typeof o.profileId === 'string' ? o.profileId.slice(0, 100) : undefined,
    });
  });
  secureIpc.handle('calls:get', (_e, callId: unknown) => getCall(id(callId)));
  secureIpc.handle('calls:delete', (_e, callId: unknown) => {
    if (id(callId) === liveCallId()) throw new Error('This call is still running. Stop listening first.');
    deleteCall(id(callId));
  });
  secureIpc.handle('calls:update', (_e, callId: unknown, patch: unknown) => {
    const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
    return updateCall(id(callId), {
      title: typeof p.title === 'string' ? p.title : undefined,
      counterpart: typeof p.counterpart === 'string' ? p.counterpart : undefined,
    });
  });
  secureIpc.handle('calls:show-file', (_e, callId: unknown) => {
    const call = getCall(id(callId));
    if (call.file) shell.showItemInFolder(call.file);
  });
  secureIpc.handle('calls:counterparts', () => listCounterparts());
  // The user picks where the document goes; nothing is written without that choice.
  secureIpc.handle('calls:export-md', async (e, callId: unknown) => {
    const call = getCall(id(callId));
    const owner = BrowserWindow.fromWebContents(e.sender);
    const options = { title: mainText('exportTitle'), defaultPath: exportFileName(call), filters: [{ name: 'Markdown', extensions: ['md'] }] };
    const r = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
    if (r.canceled || !r.filePath) return false;
    writeFileSync(r.filePath, callMarkdown(call), 'utf8');
    return true;
  });

  // Summarize a saved call (e.g. one from before summaries existed, or a transcript-only call).
  secureIpc.handle('calls:summarize', async (_e, callId: unknown, tier: unknown) => {
    const call = getCall(id(callId));
    if (call.transcript.length < 2) throw new Error('Not enough was said for a summary.');
    const profile = call.profileId && call.profileExists
      ? getProfileForUse(call.profileId) : null;
    const summary = await summarizeCall(savedCallSummaryInput(call, profile, getSettings(), tier));
    setCallSummary(call.id, summary);
    if (call.file) insertSummaryIntoFile(call.file, summary);
    autoSendCall(call.id);
    void flushFollowUps();
    return summary;
  });
}
