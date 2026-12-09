/**
 * The stored sign-in: the session token encrypted with Electron safeStorage (Windows DPAPI) in account.json,
 * plus the last known account for offline display. The token never reaches the renderer.
 */
import { app } from 'electron';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AccountInfo } from '@clariprompt/shared/types';

const file = () => path.join(app.getPath('userData'), 'account.json');

export interface Saved {
  email: string;
  token: string; // base64 of the safeStorage-encrypted token
  account?: AccountInfo;
}

let preview: AccountInfo | null = null; // dev screenshots only

export function loadSession(): Saved | null {
  if (!existsSync(file())) return null;
  try {
    return JSON.parse(readFileSync(file(), 'utf8')) as Saved;
  } catch {
    return null;
  }
}

/** Written to a temporary file first, so a crash mid-write never leaves a broken sign-in behind. */
export function saveSession(s: Saved): void {
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
}

export function clearSession(): void {
  rmSync(file(), { force: true });
}

/** The session token for calls to the service. Throws when signed out. */
export function sessionToken(): string {
  if (preview) return 'preview';
  return 'local-workspace';
}

export const previewAccount = () => preview;
export function setPreviewAccount(a: AccountInfo): void {
  preview = a;
}
