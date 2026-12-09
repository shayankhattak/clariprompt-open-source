/** Local structural parsing only. PDF scripts are never executed and bytes never leave the device here. */
export async function validatePdf(bytes: Uint8Array): Promise<void> {
  if (!bytes.length) throw new Error('PDF is empty. Choose a PDF containing at least one page.');
  if (!/^%PDF-\d\.\d/.test(new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).trimStart())) throw new Error('This file is not a PDF. Export it as PDF and try again.');
  if (!new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 1024))).includes('%%EOF')) throw new Error('This PDF appears incomplete. Export a fresh copy and try again.');
  try {
    const { PDFDocument } = await import('pdf-lib');
    const document = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: true });
    if (!document.getPageCount()) throw new Error('no pages');
    if (document.getPageCount() > 50) throw new Error('too many pages');
    // Resolve every page, rather than accepting a catalog whose page tree is broken.
    document.getPages().forEach(page => page.getSize());
  } catch (error) {
    if (error instanceof Error && error.message === 'too many pages') throw new Error('This PDF has more than 50 pages. Export just the relevant pages before importing.');
    if (error instanceof Error && /encrypt/i.test(error.name + error.message)) throw new Error('This PDF is password-protected. Export an unlocked copy and try again.');
    throw new Error('This PDF is damaged or has no readable pages. Export a fresh copy and try again.');
  }
}

export async function validatePdfBase64(content: string): Promise<void> {
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(content), character => character.charCodeAt(0)); }
  catch { throw new Error('This PDF could not be decoded. Remove it after saving a copy, then import a fresh PDF.'); }
  await validatePdf(bytes);
}
