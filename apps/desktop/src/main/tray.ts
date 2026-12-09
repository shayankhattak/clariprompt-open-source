/**
 * The notification-area icon: ClariPrompt keeps running there when its window is closed (Settings → During calls),
 * so meeting detection and the start/stop shortcut keep working. Left-click opens the window.
 */
import { BrowserWindow, Menu, nativeImage, Tray, type NativeImage } from 'electron';
import { appText } from './main-i18n';
import { iconPath } from './paths';

let tray: Tray | null = null;
let recordingTray: NativeImage | null = null;
let recordingBadge: NativeImage | null = null;

/** Paint a red dot (with a light rim) into a BGRA bitmap, bottom-right, sized to the image. */
function paintDot(bmp: Buffer, width: number, height: number, full = false): void {
  const r = full ? width / 2 - 1 : Math.round(width * 0.24);
  const cx = full ? width / 2 - 0.5 : width - r - 1, cy = full ? height / 2 - 0.5 : height - r - 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const d = Math.hypot(x - cx, y - cy), i = (y * width + x) * 4;
    if (d <= r) { bmp[i] = 0x48; bmp[i + 1] = 0x48; bmp[i + 2] = 0xef; bmp[i + 3] = 0xff; }
    else if (!full && d <= r + 1.5) { bmp[i] = 0xff; bmp[i + 1] = 0xff; bmp[i + 2] = 0xff; bmp[i + 3] = 0xff; }
  }
}

/** The tray icon with a red recording dot, so listening is visible even when every window is hidden. */
function trayImage(listening: boolean): NativeImage | string {
  if (!listening) return iconPath();
  if (!recordingTray) {
    const img = nativeImage.createFromPath(iconPath()).resize({ width: 32, height: 32 });
    const { width, height } = img.getSize();
    const bmp = Buffer.from(img.toBitmap());
    paintDot(bmp, width, height);
    recordingTray = nativeImage.createFromBitmap(bmp, { width, height });
  }
  return recordingTray;
}

/** A small red dot for the taskbar button while listening. */
function badgeImage(): NativeImage {
  if (!recordingBadge) {
    const bmp = Buffer.alloc(16 * 16 * 4);
    paintDot(bmp, 16, 16, true);
    recordingBadge = nativeImage.createFromBitmap(bmp, { width: 16, height: 16 });
  }
  return recordingBadge;
}
let handlers: { open: () => void; toggle: () => void; quit: () => void; listening: () => boolean; updateReady: () => boolean; update: () => void } | null = null;

export function createTray(h: NonNullable<typeof handlers>): void {
  handlers = h;
  if (tray && !tray.isDestroyed()) return refreshTray();
  tray = new Tray(iconPath());
  tray.on('click', () => handlers?.open());
  refreshTray();
}

/** Rebuild the menu (listening changed, or the screen language did). */
export function refreshTray(): void {
  if (!tray || tray.isDestroyed() || !handlers) return;
  const h = handlers;
  const listening = h.listening();
  tray.setToolTip(listening ? appText('tray.tooltipListening') : 'ClariPrompt');
  try {
    tray.setImage(trayImage(listening));
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setOverlayIcon(listening ? badgeImage() : null, listening ? appText('tray.tooltipListening') : '');
  } catch { /* an icon problem must never break the menu */ }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: appText('tray.open'), click: () => h.open() },
      { label: listening ? appText('tray.stop') : appText('tray.start'), click: () => h.toggle() },
      { type: 'separator' },
      // Updates install when ClariPrompt quits; kept in the tray it may not quit for weeks, so offer it here.
      ...(h.updateReady() ? [{ label: appText('update.restart'), enabled: !listening, click: () => h.update() }] : []),
      { label: appText('tray.quit'), click: () => h.quit() },
    ]),
  );
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
