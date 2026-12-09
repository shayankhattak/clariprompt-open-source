import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Compare full decoded paths; a file: origin alone is not a trust boundary. */
export function trustedDocumentUrl(url: string, expected: string): boolean {
  try {
    const parsed = new URL(url);
    const normalize = (p: string) => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
    return parsed.protocol === 'file:' && normalize(fileURLToPath(parsed)) === normalize(expected);
  } catch { return false; }
}
