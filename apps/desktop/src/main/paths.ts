import { app } from 'electron';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadSession, previewAccount } from './service/session';
import { localWorkspace } from './local-workspace';

/** All user data (profiles DB, transcripts, account session, settings) lives in %APPDATA%\clariprompt. */
export function dataDir(): string {
  if (!previewAccount()) return localWorkspace.directory();
  const email = previewAccount()?.email ?? loadSession()?.email;
  return path.join(app.getPath('userData'), 'accounts', email ? createHash('sha256').update(email.trim().toLowerCase()).digest('hex') : 'guest');
}

/** Window / taskbar icon (shipped next to the app code, in dev and when installed). */
export function iconPath(): string {
  return path.join(app.getAppPath(), 'assets', 'icon.ico');
}
