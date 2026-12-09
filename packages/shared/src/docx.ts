/**
 * Plain text from a Word .docx file, with no dependencies: a .docx is a zip archive whose word/document.xml
 * holds the text. Inflating is passed in (Node's zlib on desktop, DecompressionStream in the browser).
 * Paragraphs and table cells become lines; formatting, images and comments are dropped.
 */
export type InflateRaw = (data: Uint8Array) => Promise<Uint8Array>;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function zipEntry(zip: Uint8Array, wanted: string): { method: number; data: Uint8Array } {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end-of-central-directory record sits in the last 22 bytes plus an optional comment (up to 64 KB).
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a Word document (.docx)');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > zip.length || view.getUint32(p, true) !== CENTRAL) break;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (name === wanted) {
      if (view.getUint32(p + 24, true) > 8 * 1024 * 1024) throw new Error('expanded Word document is larger than 8 MB');
      if (local + 30 > zip.length) break;
      if (view.getUint32(local, true) !== LOCAL) break;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + size > zip.length) break;
      return { method, data: zip.subarray(start, start + size) };
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('not a Word document (.docx)');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()],
  );

/** Text of a word/document.xml body: runs joined, tabs and breaks kept, one line per paragraph. */
export function documentXmlToText(xml: string): string {
  let out = '';
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>|<\/w:p>/g)) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[0] === '<w:tab/>') out += '\t';
    else out += '\n';
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function docxToText(file: Uint8Array, inflateRaw: InflateRaw): Promise<string> {
  const { method, data } = zipEntry(file, 'word/document.xml');
  const xml = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
  if (!xml) throw new Error('this Word document uses an unsupported format');
  if (xml.length > 8 * 1024 * 1024) throw new Error('expanded Word document is larger than 8 MB');
  return documentXmlToText(new TextDecoder().decode(xml));
}
