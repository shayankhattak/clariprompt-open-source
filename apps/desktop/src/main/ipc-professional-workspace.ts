import { dialog, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import { createProfessionalWorkspace, WorkspaceAssist, WorkspaceExport, WorkspaceImport, WorkspaceQuery } from '@clariprompt/app/engine/workspace';
import { request } from '@clariprompt/app/engine/http';
import { WorkProvider, WorkReadRequest, WorkSearchRequest } from '@clariprompt/shared/workspace';
import { artifactFile } from '@clariprompt/shared/workspace-export';
import { z } from 'zod';
import { secureIpc } from './security';
import { getWorkflow, actWorkflow } from './workflow';
import { getCall, listCalls } from './calls';
import { getSettings } from './settings';
import { API_BASE } from './service/config';

export function registerProfessionalWorkspaceIpc() {
  const api = createProfessionalWorkspace({
    get: async () => getWorkflow(), act: async action => actWorkflow(action), listCalls: async (q, o) => listCalls(q, o), getCall: async id => getCall(id), settings: async () => getSettings(),
    connect: async provider => {
      const result = await request<{ url: string }>('/v1/account/work-sources/connect', { auth: true, method: 'POST', body: { provider } });
      const url = new URL(result.url); if (url.origin !== new URL(API_BASE).origin || url.pathname !== '/v1/work-sources/authorize') throw Error('Work callback does not match this ClariPrompt service.');
      await shell.openExternal(url.toString());
    },
    exportArtifact: async input => {
      const artifact = getWorkflow().workspace.artifacts.find(a => a.id === input.id); if (!artifact) throw Error('This draft no longer exists.');
      const file = artifactFile(artifact, input.format), result = await dialog.showSaveDialog({ title: 'Save work draft', defaultPath: file.name, filters: [{ name: input.format === 'email' ? 'Email draft' : 'Markdown', extensions: [input.format === 'email' ? 'eml' : 'md'] }] });
      if (result.canceled || !result.filePath) return false; writeFileSync(result.filePath, file.text, 'utf8'); return true;
    },
  });
  secureIpc.handle('work:status', () => api.sources.status());
  secureIpc.handle('work:connect', (_e, provider: unknown) => api.sources.connect(WorkProvider.parse(provider)));
  secureIpc.handle('work:disconnect', (_e, id: unknown) => api.sources.disconnect(z.uuid().parse(id)));
  secureIpc.handle('work:search', (_e, input: unknown) => api.sources.search(WorkSearchRequest.parse(input)));
  secureIpc.handle('work:read', (_e, input: unknown) => api.sources.read(WorkReadRequest.parse(input)));
  secureIpc.handle('work:records', (_e, input: unknown) => api.records(WorkspaceQuery.parse(input || {})));
  secureIpc.handle('work:briefing', () => api.briefing());
  secureIpc.handle('work:assist', (_e, input: unknown) => api.assist(WorkspaceAssist.parse(input)));
  secureIpc.handle('work:import', (_e, input: unknown) => api.importRemote(WorkspaceImport.parse(input)));
  secureIpc.handle('work:refresh', (_e, id: unknown) => api.refreshSource(z.string().min(1).max(300).parse(id)));
  secureIpc.handle('work:sync', () => api.syncSources());
  secureIpc.handle('work:export', (_e, input: unknown) => api.exportArtifact(WorkspaceExport.parse(input)));
}
