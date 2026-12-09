/** Feedback/status/release IPC has no live-session or window lifecycle state. */
import { app } from 'electron';
import { release as osRelease } from 'node:os';
import { FeedbackBody } from '@clariprompt/shared/feedback';
import { request } from '@clariprompt/app/engine/http';
import { createFeedbackDraftStore } from './feedback-draft';
import { createReleaseStore } from './release-store';
import { dataDir } from './paths';
import { APP_VERSION } from './service/config';
import { secureIpc } from './security';

export function registerFeedbackIpc(): void {
  const drafts = createFeedbackDraftStore(dataDir);
  const releases = createReleaseStore(() => app.getPath('userData'), APP_VERSION);
  // Establish a fresh-install baseline before the first sign-in creates account.json.
  try { releases.state(); } catch { /* Release notes must not prevent the app from starting. */ }
  secureIpc.handle('feedback:draft-get', () => drafts.get());
  secureIpc.handle('feedback:draft-set', (_e, input) => drafts.set(input));
  secureIpc.handle('feedback:list', (_e, before: unknown) => {
    if (before !== undefined && (typeof before !== 'string' || !/^[a-f0-9-]{36}$/.test(before))) throw new Error('Invalid feedback page');
    return request('/v1/account/feedback' + (before ? '?before=' + before : ''), { auth: true });
  });
  secureIpc.handle('feedback:screenshot', (_e, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid feedback reference');
    return request('/v1/account/feedback/' + id + '/screenshot', { auth: true });
  });
  secureIpc.handle('service-status:get', () => request('/v1/status'));
  secureIpc.handle('releases:state', () => releases.state());
  secureIpc.handle('releases:dismiss', (_e, version: string) => releases.dismiss(version));
  secureIpc.handle('feedback:diagnostics', () => ({ version: APP_VERSION, system: `Windows ${osRelease()}`, screen: 'feedback' }));
  secureIpc.handle('feedback:submit', (_e, input: unknown) => {
    const body = FeedbackBody.parse(input);
    if (body.platform !== 'desktop') throw new Error('Invalid feedback platform');
    return request('/v1/account/feedback', { method: 'POST', body, auth: true });
  });
 }
