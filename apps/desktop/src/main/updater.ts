/** Store packages update through Microsoft Store; signed direct installs use their pinned update feed. */
import { app, shell } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { UpdateState } from '@clariprompt/app/bridge';
import { olderThan } from '@clariprompt/shared/version';
import { WEB_PAGES } from './service/config';

export const STORE_UPDATE_URL = 'ms-windows-store://pdp/?ProductId=9MTT671BZ9L3';
const CHECK_EVERY_MS = 4 * 60 * 60_000;
let state: UpdateState = { supported: false, status: 'idle', channel: process.windowsStore ? 'store' : 'manual', currentVersion: app.getVersion() };
let notify: (s: UpdateState) => void = () => {};
let install: (() => void) | null = null;
let checking: Promise<UpdateState> | null = null;
let started = false;

export const updateState = (): UpdateState => ({ ...state });
function set(next: Partial<UpdateState>): void { state = { ...state, ...next }; notify(updateState()); }

/** Never use an installer update feed to replace a Store package. */
export function updatesConfigured(): boolean {
  return !process.windowsStore && app.isPackaged && existsSync(path.join(process.resourcesPath, 'app-update.yml'));
}

export async function startUpdater(onState: (s: UpdateState) => void): Promise<void> {
  notify = onState;
  if (started) { notify(updateState()); return; }
  started = true;
  set({ channel: process.windowsStore ? 'store' : updatesConfigured() ? 'installer' : 'manual' });
  if (updatesConfigured()) {
    const { autoUpdater } = await import('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = null;
    set({ supported: true });
    autoUpdater.on('checking-for-update', () => { if (state.status !== 'ready' && state.status !== 'downloading') set({ status: 'checking' }); });
    autoUpdater.on('update-available', info => set({ status: 'downloading', version: info.version, progress: 0, available: undefined }));
    autoUpdater.on('download-progress', info => { if (state.status === 'downloading') set({ progress: Math.max(0, Math.min(100, Number.isFinite(info.percent) ? info.percent : 0)) }); });
    autoUpdater.on('update-not-available', () => { if (state.status !== 'ready' && state.status !== 'downloading') set({ status: 'idle', checkedAt: Date.now(), available: undefined }); });
    autoUpdater.on('update-downloaded', info => set({ status: 'ready', version: info.version, progress: 100, checkedAt: Date.now() }));
    autoUpdater.on('error', () => { if (state.status !== 'ready') set({ status: 'error' }); });
    install = () => autoUpdater.quitAndInstall(true, true);
  }
  if (!app.isPackaged) return;
  // Manual GitHub checks avoid a required service and background network traffic.
  if (state.supported) {
    void checkForUpdate();
    setInterval(() => void checkForUpdate(), CHECK_EVERY_MS).unref();
  }
}

/** Store releases have a separate published-version flag so pending packages never trigger false updates. */
export function noteLatestVersion(latest: string | undefined): void {
  if (!latest || !app.isPackaged || state.supported) return;
  set({ available: olderThan(app.getVersion(), latest) ? latest : undefined });
}

export function checkForUpdate(): Promise<UpdateState> {
  if (checking) return checking;
  if (state.status === 'ready' || state.status === 'downloading') return Promise.resolve(updateState());
  checking = (async () => {
    set({ status: 'checking' });
    try {
      if (state.supported) {
        const { autoUpdater } = await import('electron-updater');
        await autoUpdater.checkForUpdates();
      } else {
        if (process.windowsStore) {
          // Store packages check/install through the Store, never through an owner API.
          await shell.openExternal(STORE_UPDATE_URL);
        } else {
          const response = await fetch('https://api.github.com/repos/shayankhattak/clariprompt-open-source/releases/latest', {
            headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000), redirect: 'error',
          });
          if (response.status === 404) set({ available: undefined });
          else {
            if (!response.ok) throw Error('Release lookup failed');
            const release = await response.json() as { tag_name?: unknown };
            const tag = typeof release.tag_name === 'string' ? release.tag_name.replace(/^(?:desktop-)?v/, '') : '';
            if (!/^\d+\.\d+\.\d+$/.test(tag)) throw Error('Invalid release version');
            noteLatestVersion(tag);
          }
        }
      }
      if (state.status === 'checking') set({ status: 'idle', checkedAt: Date.now() });
    } catch { if (state.status !== 'ready') set({ status: 'error' }); }
    return updateState();
  })().finally(() => { checking = null; });
  return checking;
}

/** Main IPC and tray callers must stop active calls before initiating installation. */
export async function installUpdate(): Promise<void> {
  if (process.windowsStore) { await shell.openExternal(STORE_UPDATE_URL); return; }
  if (!state.supported) { await shell.openExternal(WEB_PAGES.download); return; }
  if (state.status !== 'ready' || !install) throw new Error('The update is still downloading. Please try again in a moment.');
  install();
}
