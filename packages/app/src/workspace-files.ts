import { docxToText } from '@clariprompt/shared/docx';
import { WorkSource } from '@clariprompt/shared/workspace';
async function inflateBounded(bytes: Uint8Array) {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const item = await reader.read(); if (item.done) break; size += item.value.length; if (size > 8_000_000) throw Error('This Word document expands beyond the supported size.'); chunks.push(item.value); } }
  finally { await reader.cancel().catch(() => undefined); }
  const output = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; } return output;
}
export async function workspaceFile(file: File, clientId: string | null) {
  if (file.size > 4_000_000) throw Error('Choose a file smaller than 4 MB.');
  if (!/\.(txt|md|docx)$/i.test(file.name)) throw Error('Use plain text, Markdown or Word (.docx). Paste extracted text for other formats.');
  const text = /\.docx$/i.test(file.name) ? await docxToText(new Uint8Array(await file.arrayBuffer()), inflateBounded) : await file.text();
  if (text.includes('\0')) throw Error('This file does not contain supported plain text.');
  const id = crypto.randomUUID(), now = Date.now();
  return WorkSource.parse({ id, kind: 'document', title: file.name.slice(0, 300), content: text.slice(0, 100000), provider: 'local', connectionId: null, remoteId: '', group: 'document:' + id, clientId, updatedAt: now, importedAt: now, truncated: text.length > 100000 });
}
