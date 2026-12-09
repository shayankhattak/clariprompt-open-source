import { registerFeedbackIpc } from './ipc-feedback';
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, Notification, session, shell } from 'electron';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isOverlayStyle, isSource, isTier, type AppSettings, type LiveSnapshot } from '@clariprompt/shared/types';
import { MAX_BACKUP_BYTES } from '@clariprompt/shared/backup';
import { applyHotkeys, hotkeyState, releaseHotkeys } from './hotkeys';
import { createTray, refreshTray } from './tray';
import { applyRetention, deleteAccountData, exportBackup, importBackup } from './data';
import { appText, mainTranscriptLabels } from './main-i18n';
import { registerCallIpc } from './ipc-calls';
import { autoSendCall, registerIntegrationsIpc } from './ipc-integrations';
import { registerWorkflowIpc } from './ipc-workflow';
import { registerPracticeIpc } from './ipc-practice';
import { registerVoiceStyleIpc } from './ipc-voice-style';
import { toUint8 } from './ipc-util';
import { registerProfileIpc } from './ipc-profiles';
import { configureService } from '@clariprompt/app/engine/http';
import { needsConsent } from '@clariprompt/shared/consent';
import { localRuntime, createProviderSocket, registerProvidersIpc } from './local-providers';




import { LiveSession, type CallStore, type SuggestConfig } from '@clariprompt/app/engine/session';
import { memoryFor, saveCall, setCallSummary } from './calls';
import { captureScreen } from './screen-capture';
import { startMeetingDetector } from './meeting-detect';
import { LIMITS } from '@clariprompt/shared/api';
import { getOverlay, hideOverlay, isQuitting, markQuitting, recenterCamera, setOverlayStyle, showOverlay, toggleOverlay } from './overlay';
import { dataDir, iconPath } from './paths';
import { getProfileForUse } from './profiles';
import { runHeadlessSelftest } from './selftests';
import { accountState, acknowledgeConsent, enablePreviewAccount, requestCode, sessionToken, signOut, verifyCode } from './service/account';
import { API_BASE, APP_VERSION, isWebPage, WEB_PAGES } from './service/config';
import { clearSession } from './service/session';
import { insertSummaryIntoFile } from './summary-file';
import { flushFollowUps } from './follow-ups';
import { getSettings, updateSettings } from './settings';
import { secureContents, secureIpc, trustedAppUrl } from './security';
import { accountOperations } from './operation-guard';
import { runAccountSwitchSelftest } from './selftest-accounts';
import { checkForUpdate, installUpdate, startUpdater, updateState } from './updater';

// Test runs keep their data apart from the real profile (set before anything reads a path).
const USER_DATA = process.argv.find((a) => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
if (USER_DATA) app.setPath('userData', path.resolve(USER_DATA));

const SELFTEST = process.argv.includes('--selftest');
const LOCAL_TEST = !app.isPackaged && process.argv.includes('--selftest-local');
// Two-account isolation check, driven through the real window and IPC (development builds only).
const ACCOUNTS_TEST = !app.isPackaged && process.argv.includes('--selftest-accounts');
// Started by Windows at sign-in: stay in the notification area until the user opens ClariPrompt.
const HIDDEN = process.argv.includes('--hidden');
const RETENTION_EVERY_MS = 6 * 60 * 60_000;

let mainWindow: BrowserWindow | null = null;
let live: LiveSession | null = null;
let liveAnswers = false; // the running call has a profile (screen reading is offered)
let lastCall: LiveSession | null = null; // kept after Stop for the summary
let starting = false;
let stopping: Promise<string | null> | null = null;
let trayHintShown = false;
let updateNotified = false;
app.on('web-contents-created', (_event, wc) => secureContents(wc));

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    show: !SELFTEST && !LOCAL_TEST && !SCREENSHOT && !ACCOUNTS_TEST && !HIDDEN,
    title: 'ClariPrompt',
    icon: iconPath(),
    backgroundColor: '#0b0d12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Audio capture lives in this window and must keep its pace while it is hidden or minimised.
      backgroundThrottling: false,
    },
  });
  win.removeMenu();
  win.setContentProtection(getSettings().hideFromShare);
  void win.loadFile(path.join(__dirname, 'renderer', 'index.html'), {
    query: SELFTEST ? { selftest: '1' } : {},
  }).catch(() => { console.error('ClariPrompt main window failed to load.'); app.exit(1); });
  // Closing keeps ClariPrompt in the notification area (Settings → Calls), so a running call carries on.
  win.on('close', (e) => {
    if (isQuitting() || SELFTEST || SCREENSHOT || ACCOUNTS_TEST || !getSettings().closeToTray) return;
    e.preventDefault();
    win.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({ title: appText('tray.hintTitle'), body: appText('tray.hintBody'), silent: true }).show();
    }
  });
  // The hidden overlay keeps the app alive otherwise.
  win.on('closed', () => app.quit());
  // If this window's page crashes, the audio is gone: end the call and save it rather than leave it open.
  win.webContents.on('render-process-gone', () => {
    if (live || starting) void stopLive().catch(() => undefined);
  });
  return win;
}

function showMain(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Register the shortcuts that should be active now, and tell the screens which ones work. */
function syncHotkeys(): void {
  const state = applyHotkeys(getSettings().hotkeys, { call: !!live, answers: liveAnswers }, {
    toggle: () => mainWindow?.webContents.send('live:toggle'),
    suggest: () => live?.suggestNow(),
    overlay: () => toggleOverlay(getSettings().hideFromShare),
    screen: () => void askLive({ screen: true }).catch((e) => broadcast('live:error', e instanceof Error ? e.message : String(e))),
  });
  broadcast('shortcuts:state', state);
}

/** A downloaded update waits for ClariPrompt to quit; kept in the tray, say so once and offer to restart. */
function onUpdateReady(): void {
  refreshTray();
  if (updateNotified || !Notification.isSupported()) return;
  updateNotified = true;
  const n = new Notification({ title: appText('update.restart'), body: appText('update.readyBody'), silent: true });
  n.on('click', () => { if (live || starting || stopping) showMain(); else void installUpdate().catch(() => showMain()); });
  n.show();
}

/** A build without automatic updates: say once per version that a new one is on the download page. */
let availableNotified = '';
function onUpdateAvailable(version: string): void {
  if (availableNotified === version || !Notification.isSupported()) return;
  availableNotified = version;
  const n = new Notification({ title: appText('update.available', { version }), body: appText(process.windowsStore ? 'update.storeHint' : 'update.availableBody'), silent: true });
  n.on('click', () => { showMain(); });
  n.show();
}

/**
 * Start with Windows (installed app only: a development build would register Electron itself).
 * Microsoft Store build: apps can't register themselves at login there. The package declares a startup task that the
 * user switches on in Windows Settings → Apps → Startup, so turning the setting on opens that page.
 */
function applyLaunchAtLogin(on: boolean, userChanged = false): void {
  if (!app.isPackaged) return;
  if (process.windowsStore) {
    if (on && userChanged) void shell.openExternal('ms-settings:startupapps');
    return;
  }
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

/** Delete calls older than the chosen number of days (never the one running). */
function runRetention(): void {
  try {
    if (sessionTokenOrNull()) applyRetention(getSettings().retentionDays, live?.id ?? null);
  } catch {
    /* tried again later */
  }
}

function sessionTokenOrNull(): string | null {
  try {
    return sessionToken();
  } catch {
    return null;
  }
}

/** End the call: windows, shortcuts and the taskbar go back to normal, and the call is saved. */
async function stopLive(): Promise<string | null> {
  if (stopping) return stopping;
  const s = live;
  live = null;
  liveAnswers = false;
  syncHotkeys();
  hideOverlay();
  broadcast('live:state', false);
  refreshTray();
  if (!s) return null;
  lastCall = s.sessionOnly ? null : s;
  stopping = s.stop();
  try { return await stopping; } finally { stopping = null; }
}

// How the shared call engine reaches the service from this app: the stored session token.
configureService({
  apiBase: API_BASE,
  version: APP_VERSION,
  localRequest: (route, init) => localRuntime.request(route, init),
  localStream: (route, body, send, signal) => localRuntime.stream(route, body, send, signal),
  createSocket: createProviderSocket,
  authHeaders: () => ({ authorization: `Bearer ${sessionToken()}` }),
  onUnauthorized: () => accountOperations.afterOperations(() => { lastCall = null; clearSession(); }),
  socketProtocols: () => ['token', sessionToken()],
});

/** Calls are kept in this account's SQLite database, with a Markdown copy of each transcript beside it. */
function callStore(dir: string): CallStore {
  return {
    saveCall: (call) => void saveCall(call, dir),
    writeTranscript(startedAt, markdown) {
      const folder = path.join(dir, 'transcripts');
      mkdirSync(folder, { recursive: true });
      const file = path.join(folder, `${startedAt.toISOString().replace(/[:.]/g, '-')}.md`);
      writeFileSync(file, markdown);
      return file;
    },
    setSummary(callId, summary, file) {
      setCallSummary(callId, summary);
      if (file) insertSummaryIntoFile(file, summary);
      autoSendCall(callId); // Slack / webhook, if the user turned automatic sending on
      void flushFollowUps();
    },
  };
}

/** Send to every window (main + overlay). */
function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

/** Hide (or show) ClariPrompt windows in screen sharing and recordings. */
function applyContentProtection(on: boolean): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setContentProtection(on);
}

function setupMedia(): void {
  // Allow only microphone / media permissions; deny everything else.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(trustedAppUrl(wc.getURL()) && details.isMainFrame && (permission === 'media' || permission === 'display-capture'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
    !!wc && trustedAppUrl(wc.getURL()) && (trustedAppUrl(origin) || origin === 'file://') && details.isMainFrame && (permission === 'media' || permission === 'display-capture'));

  // getDisplayMedia() in the renderer → hand back the primary screen + Windows system-audio loopback.
  // The renderer immediately drops the video track; we only want "what the PC is playing" (the other side of the call).
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      if (!request.frame || request.frame !== request.frame.top || !trustedAppUrl(request.frame.url)) { callback({}); return; }
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
        .catch(() => callback({}));
    },
    { useSystemPicker: false },
  );
}

/** Answer a request during the call; with screen: true, a screenshot of the display the pointer is on goes along. */
async function askLive(o: { ask?: string; screen?: boolean }): Promise<void> {
  const s = live;
  if (!s) throw new Error('Start listening first.');
  const shot = o.screen ? await captureScreen() : undefined;
  if (live !== s) return; // the call ended while the screenshot was taken
  s.suggestNow({ ask: o.ask ?? '', ...(shot ? { screen: shot } : {}) });
}

// IPC may deliver an ArrayBuffer or a typed-array view depending on how it was serialized.
function setupIpc(): void {
  registerFeedbackIpc();
  // --- Account ---
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  secureIpc.handle('account:state', () => accountState());
  secureIpc.handle('account:request-code', (_e, email: unknown) => requestCode(str(email, 320)));
  secureIpc.handle('account:consent', async (_e, version: unknown) => {
    if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > 1000) throw new Error('Unknown consent version');
    const st = await acknowledgeConsent(version as number);
    broadcast('account:changed', st);
    return st;
  });
  secureIpc.handle('account:verify', async (_e, email: unknown, code: unknown) => {
    if (live || starting || stopping) throw new Error('Stop the call before changing accounts.');
    return accountOperations.change(async () => {
      const st = await verifyCode(str(email, 320), str(code, 20));
      lastCall = null;
      runRetention();
      broadcast('account:changed', st);
      return st;
    });
  });
  secureIpc.handle('account:sign-out', async () => {
    if (live || starting || stopping) throw new Error('Stop the call before signing out.');
    return accountOperations.change(async () => {
      const directory = dataDir(); // before the session is gone
      const wipe = getSettings().wipeOnSignOut;
      await signOut();
      if (wipe) deleteAccountData(directory);
      lastCall = null;
      const st = { signedIn: false, account: null };
      broadcast('account:changed', st);
      return st;
    });
  });
  secureIpc.handle('web:open', (_e, page: unknown) => {
    if (!isWebPage(page)) throw new Error('Unknown page');
    if (['plans', 'topup', 'manage'].includes(page)) throw new Error('This app uses your own provider keys. There are no ClariPrompt purchases.');
    if (process.windowsStore && page === 'download') return shell.openExternal('ms-windows-store://pdp/?ProductId=9MTT671BZ9L3');
    return shell.openExternal(WEB_PAGES[page]);
  });

  // --- Updates ---
  secureIpc.handle('updates:state', () => updateState());
  secureIpc.handle('updates:check', () => checkForUpdate());
  secureIpc.handle('updates:install', () => {
    if (live || starting || stopping) throw new Error('Stop the call before updating.');
    return installUpdate();
  });

  // --- Settings ---
  secureIpc.handle('settings:get', () => getSettings());
  secureIpc.handle('settings:set', (_e, patch: unknown) => {
    const before = getSettings();
    const next = updateSettings((patch ?? {}) as Partial<AppSettings>);
    applyContentProtection(next.hideFromShare);
    if (next.launchAtLogin !== before.launchAtLogin) applyLaunchAtLogin(next.launchAtLogin, true);
    if (JSON.stringify(next.hotkeys) !== JSON.stringify(before.hotkeys)) syncHotkeys();
    if (next.retentionDays !== before.retentionDays) runRetention();
    if (next.uiLanguage !== before.uiLanguage) refreshTray();
    return next;
  });
  secureIpc.handle('shortcuts:state', () => hotkeyState());

  // --- Local data ---
  secureIpc.handle('data:delete-all', async () => {
    if (live || starting || stopping) throw new Error('Stop the call before deleting your data.');
    if (!sessionTokenOrNull()) throw new Error('Sign in to ClariPrompt first.');
    lastCall = null;
    deleteAccountData();
  });
  secureIpc.handle('backup:export', async (e) => {
    const owner = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: appText('backup.saveTitle'),
      defaultPath: `ClariPrompt backup ${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const r = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
    if (r.canceled || !r.filePath) return false;
    writeFileSync(r.filePath, JSON.stringify(exportBackup(getSettings())), { encoding: 'utf8', mode: 0o600 });
    return true;
  });
  secureIpc.handle('backup:import', async (e) => {
    const owner = BrowserWindow.fromWebContents(e.sender);
    const options: Electron.OpenDialogOptions = { title: appText('backup.openTitle'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] };
    const r = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    if (r.canceled || !r.filePaths[0]) return '';
    if (statSync(r.filePaths[0]).size > MAX_BACKUP_BYTES) throw new Error(appText('backup.tooLarge'));
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(r.filePaths[0], 'utf8'));
    } catch {
      throw new Error(appText('backup.notBackup'));
    }
    const n = importBackup(data);
    const counts = { profiles: n.profiles, notes: n.notes, calls: n.calls };
    const skipped = n.intakeSkipped.length ? ' ' + appText('backup.intakeSkipped', { names: n.intakeSkipped.join(', ') }) : '';
    return (n.profiles + n.notes + n.calls ? appText('backup.restoredDesktop', counts) : appText('backup.nothingNew')) + skipped;
  });

  // --- Windows ---
  secureIpc.handle('window:always-on-top', (e, on: unknown) => {
    BrowserWindow.fromWebContents(e.sender)?.setAlwaysOnTop(on === true, 'floating');
  });
  secureIpc.handle('overlay:opacity', (_e, v: unknown) => {
    if (typeof v === 'number' && v >= 0.4 && v <= 1) getOverlay('panel')?.setOpacity(v);
  });
  secureIpc.handle('overlay:set-style', (_e, style: unknown) => {
    if (!isOverlayStyle(style)) throw new Error('Invalid overlay style');
    setOverlayStyle(style, getSettings().hideFromShare);
    broadcast('overlay:style', style);
    return getSettings();
  });
  secureIpc.handle('overlay:recenter', () => recenterCamera());
  // Under-camera strip: click-through except while the pointer is over its control bar.
  secureIpc.on('overlay:mouse', (e, interactive: unknown) => {
    const w = getOverlay('camera');
    if (w && e.sender === w.webContents) w.setIgnoreMouseEvents(interactive !== true, { forward: true });
  });
  // Readiness check for the Live screen (no paid calls).
  secureIpc.handle('health:check', async () => {
    const st = getSettings();
    return { account: await accountState(), hideFromShare: st.hideFromShare, tier: st.tier };
  });
  secureIpc.handle('overlay:toggle', () => toggleOverlay(getSettings().hideFromShare));
  secureIpc.handle('window:show-main', () => showMain());
  secureIpc.handle('overlay:hide', () => hideOverlay());
  secureIpc.handle('overlay:visible', () => !!getOverlay()?.isVisible());

  // --- Live listening ---
  secureIpc.handle('live:start', async (_e, profileId: unknown, context: unknown, options: unknown) => {
    if (live || starting || stopping) throw new Error('Listening is already starting or stopping.');
    starting = true;
    try {
    sessionToken(); // throws "Sign in to ClariPrompt first." when signed out
    if (needsConsent((await accountState()).account?.consentAck)) throw Error('Confirm that you will tell call participants and obtain their agreement before listening.');
    const st = getSettings();
    // Older renderers sent a bare takeover flag as the third argument.
    const profileOwner = dataDir();
    const opts = (options && typeof options === 'object' ? options : { takeover: options === true }) as { takeover?: unknown; counterpart?: unknown; sessionOnly?: unknown };
    const counterpart = typeof opts.counterpart === 'string' ? opts.counterpart.trim().slice(0, 120) : '';
    let suggest: SuggestConfig | undefined;
    if (typeof profileId === 'string' && profileId) {
      suggest = {
        autoSuggest: st.autoSuggest,
        tier: st.tier,
        profile: getProfileForUse(profileId),
        refreshContext: async () => {
          if (dataDir() !== profileOwner) throw Error('Your account changed.');
          const profile = getProfileForUse(profileId), memory = memoryFor(counterpart, dataDir(), profileId);
          return { profile, memory, revision: JSON.stringify([profile.brain, memory]) };
        },
        context: typeof context === 'string' ? context.slice(0, LIMITS.contextChars) : '',
        webSearch: st.webSearch,
        answerStyle: st.answerStyle,
        voiceProfile: st.voiceProfile,
        liveNotes: st.liveNotes,
        memory: memoryFor(counterpart, dataDir(), profileId),
        prefetch: st.prefetchAnswers,
        writeIn: st.writeIn,
      };
    }
    const s = new LiveSession(
      {
        onUpdate: (u) => broadcast('live:update', u),
        onSuggestion: (sg) => broadcast('live:suggestion', sg),
        onNotes: (n) => broadcast('live:notes', n),
        onError: (m) => broadcast('live:error', m),
        onNotice: (m) => broadcast('live:notice', m),
        onTranslation: (t) => broadcast('live:translation', t),
        onStream: (h) => broadcast('live:stream', h),
        onEcho: (e) => broadcast('live:echo', e),
      },
      callStore(dataDir()),
      suggest,
      {
        diarize: st.panelMode, takeover: opts.takeover === true, language: st.language, translateTo: st.translateTo, counterpart, sessionOnly: opts.sessionOnly === true,
        context: typeof context === 'string' ? context.slice(0, LIMITS.contextChars) : '',
        liveNotes: st.liveNotes, answerStyle: st.answerStyle, voiceProfile: st.voiceProfile, writeIn: st.writeIn,
        labels: mainTranscriptLabels(),
      },
    );
    await s.start();
    // The window that captures audio crashed while connecting: there is nothing to listen with.
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isCrashed()) {
      await s.stop();
      throw new Error('ClariPrompt’s window closed while starting. Please start again.');
    }
    live = s;
    liveAnswers = !!suggest;
    lastCall = null;
    broadcast('live:state', true);
    refreshTray();
    if (st.overlay) showOverlay(st.hideFromShare);
    // ClariPrompt stays on the taskbar during calls: keeping notes private must not mean hiding that it runs.
    // Global hotkeys: work while the call app (Meet/Teams/WhatsApp) has focus.
    syncHotkeys();
    if (SELFTEST) {
      // Check the overlay actually rendered.
      setTimeout(async () => {
        const ov = getOverlay();
        const text = ov ? await ov.webContents.executeJavaScript('document.querySelector(".ov")?.innerText ?? "NO OVERLAY DOM"') : 'NO OVERLAY WINDOW';
        console.log(`[selftest] overlay visible=${!!ov?.isVisible()} protected=${getSettings().hideFromShare} text=${JSON.stringify(text)}`);
      }, 2500);
    }
    } finally { starting = false; }
  });
  secureIpc.on('live:audio', (_e, source: unknown, data: unknown) => {
    if (!live || !isSource(source)) return;
    const bytes = toUint8(data);
    if (bytes) live.audio(source, bytes);
  });
  secureIpc.on('live:suggest-now', () => live?.suggestNow());
  // The headphones banner (shown when the mic hears the call through the speakers).
  secureIpc.handle('live:echo', (_e, action: unknown) => {
    if (action === 'headphones' || action === 'ignore') live?.echoAction(action);
  });
  // The Reconnect button after a transcript stopped (out of credits, another device, long outage).
  secureIpc.handle('live:reconnect', async (_e, takeover: unknown) => {
    if (!live) throw new Error('Start listening first.');
    await live.reconnect(takeover === true);
  });
  // A typed request or quick action from the main window or overlay, optionally with a screenshot.
  secureIpc.handle('live:ask', async (_e, o: unknown) => {
    const req = (o && typeof o === 'object' ? o : {}) as { ask?: unknown; screen?: unknown };
    try {
      await askLive({ ask: typeof req.ask === 'string' ? req.ask.slice(0, LIMITS.askChars) : '', screen: req.screen === true });
    } catch (e) {
      // Also tell windows that can't show the rejection themselves (the click-through camera strip).
      broadcast('live:error', e instanceof Error ? e.message : String(e));
      throw e;
    }
  });
  // Fast/Pro switch: saved as the default, and applied to a running call immediately.
  secureIpc.handle('live:set-tier', (_e, tier: unknown) => {
    if (!isTier(tier)) throw new Error('Invalid tier');
    live?.setTier(tier);
    const next = updateSettings({ tier });
    broadcast('live:tier', tier); // keep main window and overlay toggles in sync
    return next;
  });
  secureIpc.handle(
    'live:snapshot',
    (): LiveSnapshot => ({
      running: !!live,
      tier: getSettings().tier,
      ...(live?.snapshot() ?? { hasProfile: false, lines: [], suggestion: null, notes: null }),
    }),
  );
  // The overlay asks to stop; audio capture lives in the main window, so it does the stopping.
  secureIpc.on('live:request-stop', () => mainWindow?.webContents.send('live:request-stop'));
  secureIpc.handle('live:stop', async () => {
    if (starting) throw new Error('Listening is still starting. Please try again.');
    return stopLive();
  });
  secureIpc.handle('live:summarize', async (_e, tier: unknown) => {
    if (!lastCall) throw new Error('No finished call to summarize.');
    return lastCall.summarize(isTier(tier) ? tier : 'fast', getSettings().proDepth);
  });

  secureIpc.on('selftest:result', (_e, result: unknown) => {
    console.log('[selftest]', JSON.stringify(result, null, 2));
    app.exit(0);
  });
}

if (SELFTEST) {
  // Surface renderer errors (main window and overlay) in the terminal.
  app.on('web-contents-created', (_e, wc) => {
    wc.on('console-message', (...args: unknown[]) => {
      const ev = args[0] as { level?: string | number; message?: string };
      const level = ev.level ?? args[1];
      const message = ev.message ?? args[2];
      if (level === 'error' || level === 3) console.log('[renderer error]', message);
    });
    wc.on('render-process-gone', (_ev, d) => console.log('[renderer crashed]', d.reason));
  });
}

// One ClariPrompt at a time: a second launch (e.g. double-clicking the shortcut again) focuses the first.
app.setAppUserModelId('com.clariprompt.app');
// Headless runs (self-tests, --import) may run alongside the open app.
const SCREENSHOT = process.argv.find((a) => a.startsWith('--screenshot='))?.slice('--screenshot='.length);
const isSelftestRun = process.argv.some(
  (a) =>
    a.startsWith('--selftest') || a === '--import' || a === '--practice' || a === '--sign-in' || a === '--sign-out' || a.startsWith('--screenshot='),
);
const gotLock = isSelftestRun || app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  const selftest = await runHeadlessSelftest(process.argv);
  if (selftest) {
    app.exit(selftest === 'passed' ? 0 : 1);
    return;
  }
  if (SCREENSHOT) enablePreviewAccount();
  setupMedia();
  setupIpc();
  registerProvidersIpc(() => !!live || starting || !!stopping);
  registerProfileIpc();
  registerCallIpc(() => live?.id ?? null);
  registerIntegrationsIpc();
  registerWorkflowIpc();
  registerPracticeIpc();
  registerVoiceStyleIpc();
  mainWindow = createWindow();
  if (LOCAL_TEST) {
    const { runLocalAcceptance } = await import('./selftest-local');
    let networkAttempts = 0;
    globalThis.fetch = async () => { networkAttempts++; throw Error('Network is disabled for local acceptance.'); };
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => { networkAttempts++; callback({ cancel: true }); });
    const timer = setTimeout(() => { console.error('[local-acceptance] timed out'); app.exit(1); }, 30000);
    try { await runLocalAcceptance(mainWindow); if (networkAttempts) throw Error('Unexpected network request'); clearTimeout(timer); app.exit(0); }
    catch (error) { clearTimeout(timer); console.error('[local-acceptance]', error instanceof Error ? error.message : 'failed'); app.exit(1); }
    return;
  }
  if (SCREENSHOT) {
    // Dev aid: render every screen (and the idle overlays) to PNGs as a signed-in preview account, then quit.
    const win = mainWindow;
    const shot = async (name: string, w: BrowserWindow = win) => writeFileSync(`${SCREENSHOT}-${name}.png`, (await w.webContents.capturePage()).toPNG());
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Each screen is also checked for what people should never see: sideways scrolling, an error's class name
    // ("ServiceError: …") or text damaged by a wrong encoding ("R?unions"). Problems are listed and fail the run.
    const issues: string[] = [];
    const check = async (name: string) => {
      const found: string[] = await win.webContents.executeJavaScript(`(() => {
        const out = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) out.push('page scrolls sideways (' + root.scrollWidth + ' > ' + root.clientWidth + ')');
        const main = document.querySelector('main.main');
        if (main && main.scrollWidth > main.clientWidth + 1) out.push('screen scrolls sideways');
        const text = document.body.innerText;
        const named = text.match(/\\b(?:[A-Z][A-Za-z]*)?Error: [^\\n]{0,60}/);
        if (named) out.push('error class name shown: ' + named[0]);
        const damaged = text.match(/[^\\s]*(\\?{2,}|\\p{L}\\?\\p{L})[^\\s]*/u);
        if (damaged) out.push('damaged text: ' + damaged[0]);
        return out;
      })()`);
      for (const f of found) issues.push(`${name}: ${f}`);
    };
    win.webContents.once('did-finish-load', async () => {
      await wait(2000);
      for (const [w, h] of [[1240, 840], [960, 640]] as const) {
        win.setContentSize(w, h);
        await wait(800);
        const size = w === 1240 ? '' : `-${w}x${h}`;
        for (const page of ['live', 'practice', 'history', 'profiles', 'meetings', 'memory', 'work', 'settings']) {
          const found = await win.webContents.executeJavaScript(`(() => { const b = document.querySelector('[data-nav="${page}"]'); b?.click(); return !!b; })()`);
          if (!found) continue;
          await wait(700);
          await shot(`${page}${size}`);
          await check(`${page}${size}`);
        }
        for (const section of ['account', 'calls', 'shortcuts', 'data']) {
          await win.webContents.executeJavaScript(`document.querySelector('[data-section="${section}"]')?.click()`);
          await wait(900);
          await shot(`settings-${section}${size}`);
          await check(`settings-${section}${size}`);
        }
      }
      win.setContentSize(1240, 840);
      if (process.argv.includes('--signed-out')) {
        await win.webContents.executeJavaScript(`window.__showSignIn?.()`);
        await wait(700);
        await shot('signin');
        await check('signin');
      }
      for (const style of ['panel', 'camera'] as const) {
        setOverlayStyle(style, false);
        showOverlay(false);
        await wait(2000);
        const ov = getOverlay(style);
        if (ov) await shot(`overlay-${style}`, ov);
        hideOverlay();
      }
      writeFileSync(`${SCREENSHOT}-checks.json`, JSON.stringify({ issues }, null, 2));
      for (const issue of issues) console.error(`[screenshot] ${issue}`);
      console.log(`[screenshot] ${issues.length ? `FAILED: ${issues.length} problem(s)` : 'all screens passed the checks'}`);
      app.exit(issues.length ? 1 : 0);
    });
    return;
  }
  if (ACCOUNTS_TEST) {
    void runAccountSwitchSelftest(mainWindow, process.argv).then((ok) => app.exit(ok ? 0 : 1));
    return;
  }
  void startUpdater((s) => {
    broadcast('updates:state', s);
    if (s.status === 'ready') onUpdateReady();
    if (s.available) onUpdateAvailable(s.available);
  });
  // Offer to start when a meeting app opens a call (Settings, Calls, to turn off). Clicking starts listening.
  startMeetingDetector({
    enabled: () => getSettings().meetingDetect,
    listening: () => !!live || starting || !!stopping,
    onOpen: (m) => {
      showMain();
      mainWindow?.webContents.send('live:meeting', m.app);
    },
    // The call window closed while still listening: offer to stop (in the app, and as a notification because
    // ClariPrompt is usually in the background by then). Stopping goes through the main window, which owns capture.
    onEnded: (meetingApp) => {
      if (!live) return;
      mainWindow?.webContents.send('live:meeting-ended', meetingApp);
      if (!Notification.isSupported()) return;
      const n = new Notification({ title: appText('notify.meetingEndedTitle', { app: meetingApp }), body: appText('notify.meetingEndedBody'), silent: false });
      n.on('click', () => {
        if (live) mainWindow?.webContents.send('live:request-stop');
        showMain();
      });
      n.show();
    },
  });
  createTray({
    open: showMain,
    toggle: () => mainWindow?.webContents.send('live:toggle'),
    quit: () => app.quit(),
    listening: () => !!live,
    updateReady: () => updateState().status === 'ready',
    update: () => { if (!live && !starting && !stopping) void installUpdate().catch(() => showMain()); },
  });
  applyLaunchAtLogin(getSettings().launchAtLogin);
  // Start/stop from anywhere (audio capture lives in the main window, so it does the work).
  syncHotkeys();
  runRetention();
  setInterval(runRetention, RETENTION_EVERY_MS).unref();
  if (SELFTEST) {
    setTimeout(() => {
      console.error('[selftest] timed out');
      app.exit(1);
    }, 30000);
  }
}).catch(() => { console.error('ClariPrompt startup failed.'); app.exit(1); });

let quitReady = false;
app.on('before-quit', event => {
  if (quitReady || (!live && !stopping && !starting)) { markQuitting(); return; }
  event.preventDefault();
  if (starting) { setTimeout(() => app.quit(), 100); return; }
  const s = live;
  live = null;
  void (stopping ?? s?.stop() ?? Promise.resolve()).finally(() => { quitReady = true; markQuitting(); app.quit(); });
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  releaseHotkeys();
  globalShortcut.unregisterAll();
});
