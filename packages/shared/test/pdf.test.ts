import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { validatePdf, validatePdfBase64 } from '../src/pdf';
test('real one-page PDF passes, including base64 validation', async () => {
  const document = await PDFDocument.create(); document.addPage(); const bytes = await document.save();
  await validatePdf(bytes); await validatePdfBase64(Buffer.from(bytes).toString('base64'));
});
test('renamed text, empty, truncated and invalid-structure PDFs fail with recovery guidance', async () => {
  await assert.rejects(validatePdf(new Uint8Array()), /empty/);
  await assert.rejects(validatePdf(new TextEncoder().encode('not a PDF')), /not a PDF/);
  await assert.rejects(validatePdf(new TextEncoder().encode('%PDF-1.7\ntruncated')), /incomplete/);
  await assert.rejects(validatePdf(new TextEncoder().encode('%PDF-1.7\n%%EOF')), /damaged/);
  await assert.rejects(validatePdfBase64('%%%'), /decoded/);
});
test('encryption-declared and zero-page PDFs are rejected', async () => {
  const empty = await PDFDocument.create(); await assert.rejects(validatePdf(await empty.save({ addDefaultPage: false })), /no readable pages/);
  const encrypted = await PDFDocument.create(); encrypted.addPage();
  encrypted.context.trailerInfo.Encrypt = encrypted.context.register(encrypted.context.obj({ Filter: 'Standard' }));
  await assert.rejects(validatePdf(await encrypted.save()), /password-protected/);
});
