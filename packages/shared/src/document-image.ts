/** Bounded signature validation shared by the local reader and request admission. */
export function validImageBase64(content: string, mediaType: string | undefined): boolean {
  if (!content || content.length > 7_000_000 || content.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) return false;
  let bytes: string;
  try { bytes = atob(content.slice(0, 44)); } catch { return false; }
  if (mediaType === 'image/png') return bytes.charCodeAt(0) === 137 && bytes.slice(1, 4) === 'PNG';
  if (mediaType === 'image/jpeg') return bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216 && bytes.charCodeAt(2) === 255;
  if (mediaType === 'image/webp') return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
  return mediaType === 'image/gif' && bytes.startsWith('GIF8');
}
