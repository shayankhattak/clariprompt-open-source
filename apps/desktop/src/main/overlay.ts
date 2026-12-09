/**
 * Call overlays, shown without taking focus so the call app keeps the keyboard. Two styles:
 *   panel  → compact always-on-top window (answer, notes, transcript, controls)
 *   camera → transparent, click-through strip at the top centre of the screen, right under the webcam,
 *            showing only what to say, so your eyes stay near the camera while you read.
 * Closing only hides a window; it is reused for the next call.
 */
import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { OverlayStyle } from '@clariprompt/shared/types';
import { iconPath } from './paths';
import { getSettings, updateSettings } from './settings';

const wins: Partial<Record<OverlayStyle, BrowserWindow>> = {};
let quitting = false;

export const markQuitting = () => {
  quitting = true;
};
export const isQuitting = () => quitting;

const alive = (w?: BrowserWindow) => (w && !w.isDestroyed() ? w : null);

/** The overlay window for a style (default: the chosen style), if it exists. */
export function getOverlay(style: OverlayStyle = getSettings().overlayStyle): BrowserWindow | null {
  return alive(wins[style]);
}

const webPreferences = () => ({
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
});

export const CAMERA_SIZE = { width: 980, height: 250 };

/** Top centre of the primary display (where laptop webcams sit), or where the user dragged it. */
function cameraBounds(): Electron.Rectangle {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(CAMERA_SIZE.width, Math.round(workArea.width * 0.7));
  const { height } = CAMERA_SIZE;
  const saved = getSettings().cameraPos;
  if (saved) {
    const d = screen.getDisplayMatching({ ...saved, width, height }).workArea;
    const onScreen = saved.x + width > d.x + 40 && saved.x < d.x + d.width - 40 && saved.y >= d.y - 10 && saved.y < d.y + d.height - 40;
    if (onScreen) return { ...saved, width, height };
  }
  return { x: workArea.x + Math.round((workArea.width - width) / 2), y: workArea.y + 2, width, height };
}

const PANEL = { width: 440, height: 480 };

/** Where the side panel was left (if still on a screen), or the top right of the primary display. */
function panelBounds(): Electron.Rectangle {
  const saved = getSettings().panelBounds;
  if (saved) {
    const d = screen.getDisplayMatching(saved).workArea;
    const onScreen = saved.x + saved.width > d.x + 40 && saved.x < d.x + d.width - 40 && saved.y >= d.y - 10 && saved.y < d.y + d.height - 40;
    if (onScreen) return { ...saved, width: Math.min(saved.width, d.width), height: Math.min(saved.height, d.height) };
  }
  const { workArea } = screen.getPrimaryDisplay();
  return { ...PANEL, x: workArea.x + workArea.width - PANEL.width - 16, y: workArea.y + 16 };
}

function create(style: OverlayStyle, hideFromShare: boolean): BrowserWindow {
  const common = {
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    icon: iconPath(),
    webPreferences: webPreferences(),
  };
  let win: BrowserWindow;
  if (style === 'camera') {
    win = new BrowserWindow({
      ...common,
      ...cameraBounds(),
      title: 'ClariPrompt answer',
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      focusable: false, // clicking it never takes focus from the call app
    });
    // Click-through: the call app underneath stays usable. The renderer turns mouse input back on
    // while the pointer is over its small control bar (forward: true keeps mousemove events coming).
    win.setIgnoreMouseEvents(true, { forward: true });
    win.on('moved', () => {
      const [x, y] = win.getPosition();
      updateSettings({ cameraPos: { x, y } });
    });
  } else {
    win = new BrowserWindow({
      ...common,
      ...panelBounds(),
      minWidth: 320,
      minHeight: 220,
      title: 'ClariPrompt overlay',
      backgroundColor: '#0b0d12',
    });
    // Remember where it was moved and how big it was made (once the drag or resize settles).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remember = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!win.isDestroyed()) updateSettings({ panelBounds: win.getBounds() }); }, 400);
    };
    win.on('moved', remember);
    win.on('resized', remember);
  }
  win.setAlwaysOnTop(true, 'screen-saver'); // above full-screen call windows too
  win.setContentProtection(hideFromShare);
  void win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { view: style === 'camera' ? 'camera' : 'overlay' } }).catch(() => { if (!win.isDestroyed()) win.destroy(); });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  wins[style] = win;
  return win;
}

export function showOverlay(hideFromShare: boolean): void {
  const style = getSettings().overlayStyle;
  for (const [s, w] of Object.entries(wins)) if (s !== style) alive(w)?.hide();
  const win = getOverlay(style) ?? create(style, hideFromShare);
  if (win.webContents.isLoading()) win.once('ready-to-show', () => win.showInactive());
  else win.showInactive();
}

export function hideOverlay(): void {
  for (const w of Object.values(wins)) alive(w)?.hide();
}

const anyVisible = () => Object.values(wins).some((w) => alive(w)?.isVisible());

export function toggleOverlay(hideFromShare: boolean): void {
  if (anyVisible()) hideOverlay();
  else showOverlay(hideFromShare);
}

/** Switch styles; if an overlay is on screen, swap it right away. */
export function setOverlayStyle(style: OverlayStyle, hideFromShare: boolean): void {
  const wasVisible = anyVisible();
  updateSettings({ overlayStyle: style });
  if (wasVisible) showOverlay(hideFromShare);
}

/** Put the under-camera strip back at the top centre. */
export function recenterCamera(): void {
  updateSettings({ cameraPos: null });
  const w = getOverlay('camera');
  if (w) w.setBounds(cameraBounds());
}
