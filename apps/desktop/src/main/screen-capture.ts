/**
 * "Read my screen": one screenshot of the display the pointer is on, taken only when the user asks (button or
 * Ctrl+Shift+Y) during a call. ClariPrompt's own windows are left out when screen-share protection is on,
 * because protected windows are excluded from captures. Scaled so the longest side fits what the model reads
 * best, and sent as JPEG.
 */
import { desktopCapturer, screen } from 'electron';
import { LIMITS, type Screen } from '@clariprompt/shared/api';

export async function captureScreen(): Promise<Screen> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const px = { width: display.size.width * display.scaleFactor, height: display.size.height * display.scaleFactor };
  const ratio = Math.min(1, LIMITS.screenEdge / Math.max(px.width, px.height));
  const thumbnailSize = { width: Math.round(px.width * ratio), height: Math.round(px.height * ratio) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error("Couldn't read your screen. Try again, or type your question instead.");
  let image = source.thumbnail;
  const size = image.getSize();
  if (size.width > LIMITS.screenEdge || size.height > LIMITS.screenEdge) {
    const r = LIMITS.screenEdge / Math.max(size.width, size.height);
    image = image.resize({ width: Math.floor(size.width * r), height: Math.floor(size.height * r), quality: 'good' });
  }
  const final = image.getSize();
  const data = image.toJPEG(80).toString('base64');
  if (data.length > LIMITS.screenBase64Chars) throw new Error('The screenshot is too large to send.');
  return { mediaType: 'image/jpeg', data, width: final.width, height: final.height };
}
