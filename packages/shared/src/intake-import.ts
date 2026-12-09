import { readImportDocument, type DocumentReader } from './document-import';
import { IntakeSource, defaultUsePolicy, type UsePolicy } from './intake';

export async function readIntakeDocument(file: DocumentReader, profileId: string, policy: UsePolicy = defaultUsePolicy()): Promise<IntakeSource> {
  const ext = file.name.split('.').at(-1)?.toLowerCase() ?? '';
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
  const now = Date.now();
  let data: { kind: 'text' | 'pdf' | 'image'; title: string; content: string; mediaType?: string };
  if (types[ext]) {
    if (file.size > 5 * 1024 * 1024) throw Error('Image is larger than 5 MB.');
    const bytes = await file.bytes();
    const header = new TextDecoder('latin1').decode(bytes.slice(0, 16));
    const valid = ext === 'png' ? bytes[0] === 137 && header.slice(1, 4) === 'PNG' : ext === 'jpg' || ext === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : ext === 'webp' ? header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP' : header.startsWith('GIF8');
    if (!valid) throw Error('The image contents do not match its file type.');
    data = { kind: 'image', title: file.name, content: await file.base64(bytes), mediaType: types[ext] };
  } else data = await readImportDocument(file);
  return IntakeSource.parse({ ...data, id: crypto.randomUUID(), profileId, policy, revision: 1, createdAt: now, updatedAt: now, origin: 'document' });
}
