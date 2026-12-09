import { docxToText } from './docx';
import { validatePdf } from './pdf';
import { MAX_TEXT_NOTE_CHARS, type OrganizationNote } from './organization-input';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export interface DocumentReader {
  name: string; size: number;
  bytes(): Promise<Uint8Array>;
  text(): Promise<string>;
  base64(bytes: Uint8Array): Promise<string>;
  inflateRaw(bytes: Uint8Array): Promise<Uint8Array>;
}

/** Shared admission policy; callers own file permissions, decoding primitives and atomic insertion. */
export async function readImportDocument(file: DocumentReader): Promise<OrganizationNote & { kind: 'text' | 'pdf' }> {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (extension === '.pdf') {
    if (file.size > MAX_DOCUMENT_BYTES) throw new Error('larger than 10 MB');
    const bytes = await file.bytes();
    await validatePdf(bytes);
    return { kind: 'pdf', title: file.name, content: await file.base64(bytes) };
  }
  if (extension === '.doc') throw new Error('old Word format: save it as .docx or PDF');
  let content: string;
  if (extension === '.docx') {
    if (file.size > MAX_DOCUMENT_BYTES) throw new Error('larger than 10 MB');
    content = (await docxToText(await file.bytes(), file.inflateRaw)).trim();
    if (!content) throw new Error('no text found');
  } else if (extension === '.txt' || extension === '.md') {
    if (file.size > MAX_TEXT_NOTE_CHARS * 4) throw new Error('too long');
    content = (await file.text()).trim();
    if (!content) throw new Error('empty file');
  } else throw new Error('only PDF, Word (.docx), TXT and MD are supported');
  if (content.length > MAX_TEXT_NOTE_CHARS) throw new Error('too long');
  return { kind: 'text', title: file.name, content };
}
